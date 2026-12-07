import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminApiError, requireAdminApiClient } from "@/lib/supabase/admin-api";
import {
  deleteAdminPromotionalMaterial,
  isStoragePathReferenced,
  readAdminDesign,
  readAdminPromotionalMaterial,
  removeUnreferencedPromotionalObject,
  removeUnreferencedPromotionalUpload,
  removeUnreferencedPreviewUpload,
  removePromotionalObjectAfterReferenceCheck,
  updateAdminPromotionalMaterialAltText,
  updateAdminPromotionalMaterialImagePathAndPreview,
} from "@/lib/supabase/admin-repository";
import { isDesignUuid } from "@/lib/supabase/admin-validation";
import { isRecentPromotionalUploadCandidate, isValidPromotionalAltText, isValidPromotionalUploadPath, promotionalMaterialBelongsToDesign } from "@/lib/promotional-upload-validation";
import { validateStoredCalendarImage } from "@/lib/supabase/storage-image-validation";
import { generateAndUploadPreview } from "@/lib/supabase/preview-storage";
import { deletePromotionalMaterialWithProgress, cleanupPreviewAfterDelete, promotionalDeleteResultMessage, waitForCompletionOrDeadline } from "@/lib/promotional-material-operations";

type RouteContext = { params: Promise<{ id: string; materialId: string }> };
const BUCKET = "abumma-calendar-assets";
const SIGNED_URL_TTL_SECONDS = 300;
const AUTH_TIMEOUT_MS = 5_000;
const MATERIAL_READ_TIMEOUT_MS = 5_000;
const DELETE_TIMEOUT_MS = 8_000;
const REFERENCE_TIMEOUT_MS = 7_000;
const STORAGE_REMOVE_TIMEOUT_MS = 10_000;

function withRequestId(response: NextResponse, requestId: string): NextResponse {
  response.headers.set("X-Request-ID", requestId);
  return response;
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id, materialId } = await context.params;
  if (!isDesignUuid(id) || !isDesignUuid(materialId)) {
    return NextResponse.json({ error: "ID desain atau materi tidak valid." }, { status: 400 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Alt text tidak valid." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (Object.keys(input).length !== 1 || !Object.hasOwn(input, "altText") || !isValidPromotionalAltText(input.altText)) {
    return NextResponse.json({ error: "Alt text maksimal 500 karakter." }, { status: 400 });
  }

  try {
    await readAdminDesign(authorization.client, id);
    const material = await updateAdminPromotionalMaterialAltText(
      authorization.client,
      id,
      materialId,
      input.altText.trim(),
    );
    return NextResponse.json(
      { material: { id: material.id, alt_text: material.alt_text } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminApiError(error);
  }
}

/** Validate the newly uploaded object, generate preview, update atomically, then clean up old files. */
export async function PUT(request: Request, context: RouteContext) {
  const authorization = await requireAdminApiClient();
  if (authorization.response) return authorization.response;

  const { id, materialId } = await context.params;
  if (!isDesignUuid(id) || !isDesignUuid(materialId)) {
    return NextResponse.json({ error: "ID desain atau materi tidak valid." }, { status: 400 });
  }

  const body: unknown = await request.json().catch(() => null);
  const path = body && typeof body === "object" && "path" in body ? body.path : null;
  if (!isValidPromotionalUploadPath(path, id)) {
    return NextResponse.json({ error: "Path gambar pengganti tidak valid." }, { status: 400 });
  }

  let previewPath: string | null = null;

  try {
    await readAdminDesign(authorization.client, id);
    const current = await readAdminPromotionalMaterial(authorization.client, id, materialId);
    if (!promotionalMaterialBelongsToDesign(current, id, materialId)) {
      return NextResponse.json({ error: "Materi promosi tidak ditemukan pada desain ini." }, { status: 404 });
    }
    if (current.image_path === path) {
      return NextResponse.json({ error: "Pilih file baru sebelum mengganti gambar." }, { status: 400 });
    }

    const storage = authorization.client.storage.from(BUCKET);
    const { data: objectInfo, error: infoError } = await storage.info(path);
    if (infoError || !objectInfo || !isRecentPromotionalUploadCandidate(objectInfo.createdAt)) {
      return NextResponse.json({ error: "File pengganti tidak ditemukan atau bukan unggahan baru." }, { status: 400 });
    }
    if (!await validateStoredCalendarImage(storage, path)) {
      await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
      return NextResponse.json({ error: "Ukuran atau isi file pengganti tidak valid." }, { status: 400 });
    }

    // Generate and upload the new preview before touching the database.
    // If generation fails, clean up the new original and abort.
    try {
      previewPath = await generateAndUploadPreview(storage, path);
    } catch (genError) {
      await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
      console.warn("Promotional replacement preview generation failed, upload cleaned up.", genError);
      return NextResponse.json({ error: "Gagal membuat preview pengganti. Coba unggah ulang." }, { status: 500 });
    }

    // Atomically write both image_path and preview_image_path with the
    // existing optimistic lock on current.image_path.
    const oldPreviewPath = current.preview_image_path ?? null;
    let updated;
    try {
      updated = await updateAdminPromotionalMaterialImagePathAndPreview(
        authorization.client,
        id,
        materialId,
        current.image_path,
        path,
        previewPath,
      );
    } catch (dbError) {
      // DB write failed — clean up both new files.
      await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
      throw dbError;
    }

    // DB committed. Signed URL for admin panel (original path, admin access).
    const { data: signedData, error: signedError } = await storage.createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signedError || !signedData?.signedUrl) {
      console.warn("Promotional replacement signed URL could not be created after successful save.", signedError);
    }

    // Best-effort cleanup of old original and old preview after DB commit.
    const oldOriginalReferenced = await isStoragePathReferenced(
      authorization.client,
      current.image_path,
    ).catch(() => null);
    if (oldOriginalReferenced === false) {
      await removeUnreferencedPromotionalObject(authorization.client, id, current.image_path).catch(() => false);
    } else {
      if (oldOriginalReferenced === true) {
        console.info("Replaced promotional original is still referenced by another row; retained.", { path: current.image_path });
      } else {
        console.warn("Replaced promotional original could not be cleaned up; reference check uncertain.", { path: current.image_path });
      }
    }
    if (oldPreviewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, oldPreviewPath).catch(() => false);
    }

    return NextResponse.json(
      { replaced: true, material: updated, signedUrl: signedData?.signedUrl ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    await removeUnreferencedPromotionalUpload(authorization.client, id, path).catch(() => false);
    if (previewPath) {
      await removeUnreferencedPreviewUpload(authorization.client, previewPath).catch(() => false);
    }
    return adminApiError(error);
  }
}

/** Delete one row first; its Storage object is removed only after a fail-closed global reference check. */
export async function DELETE(request: Request, context: RouteContext) {
  const totalStartedAt = performance.now();
  const requestedId = request.headers.get("x-request-id");
  const requestId = requestedId && isDesignUuid(requestedId) ? requestedId : randomUUID();

  const authStartedAt = performance.now();
  let identityMs: number | null = null;
  let membershipMs: number | null = null;
  const authAttempt = await waitForCompletionOrDeadline(requireAdminApiClient((stage, durationMs) => {
    if (stage === "identity") identityMs = durationMs;
    else membershipMs = durationMs;
  }), AUTH_TIMEOUT_MS);
  const authMs = performance.now() - authStartedAt;
  if (authAttempt.timedOut) {
    console.info("admin_promotional_delete_timing", { requestId, identityMs, membershipMs, authMs, totalMs: performance.now() - totalStartedAt, outcome: "auth-timeout" });
    return withRequestId(NextResponse.json({ error: "Pemeriksaan Admin terlalu lama. Belum ada penghapusan yang dimulai." }, { status: 503 }), requestId);
  }
  const authorization = authAttempt.value;
  if (authorization.response) {
    console.info("admin_promotional_delete_timing", { requestId, identityMs, membershipMs, authMs, totalMs: performance.now() - totalStartedAt, outcome: "not-authorized" });
    return withRequestId(authorization.response, requestId);
  }

  const { id, materialId } = await context.params;
  if (!isDesignUuid(id) || !isDesignUuid(materialId)) {
    return withRequestId(NextResponse.json({ error: "ID desain atau materi tidak valid." }, { status: 400 }), requestId);
  }

  const readStartedAt = performance.now();
  let current;
  try {
    current = await readAdminPromotionalMaterial(
      authorization.client,
      id,
      materialId,
      AbortSignal.timeout(MATERIAL_READ_TIMEOUT_MS),
    );
  } catch (error) {
    const readMs = performance.now() - readStartedAt;
    console.info("admin_promotional_delete_timing", { requestId, authMs, readMs, totalMs: performance.now() - totalStartedAt, outcome: "material-read-failed" });
    return withRequestId(adminApiError(error), requestId);
  }
  const readMs = performance.now() - readStartedAt;
  if (!promotionalMaterialBelongsToDesign(current, id, materialId)) {
    return withRequestId(NextResponse.json({ error: "Materi promosi tidak ditemukan pada desain ini." }, { status: 404 }), requestId);
  }

  // Capture both paths before the row is deleted so cleanup can reference them
  // after the database operation completes.
  const originalPathToClean = current.image_path;
  const previewPathToClean = current.preview_image_path ?? null;

  let clientDisconnected = false;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: Record<string, unknown>) => {
        if (clientDisconnected) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify({ requestId, ...event })}\n`));
        } catch {
          clientDisconnected = true;
        }
      };

      void (async () => {
        let deleteRowMs = 0;
        let referenceCheckMs = 0;
        let storageRemoveMs = 0;
        const result = await deletePromotionalMaterialWithProgress({
          deleteTimeoutMs: DELETE_TIMEOUT_MS,
          referenceTimeoutMs: REFERENCE_TIMEOUT_MS,
          storageTimeoutMs: STORAGE_REMOVE_TIMEOUT_MS,
          isDefiniteDeleteRejection: (error) => Boolean(error && typeof error === "object" && "status" in error && (error.status === 404 || error.status === 409)),
          onPhase: (phase) => send({ type: "phase", phase }),
          deleteRow: async () => {
            const startedAt = performance.now();
            try {
              await deleteAdminPromotionalMaterial(
                authorization.client,
                id,
                materialId,
                current.image_path,
                AbortSignal.timeout(DELETE_TIMEOUT_MS),
              );
            } finally {
              deleteRowMs = performance.now() - startedAt;
            }
          },
          checkReferences: async () => {
            const startedAt = performance.now();
            try {
              return await isStoragePathReferenced(
                authorization.client,
                originalPathToClean,
                AbortSignal.timeout(REFERENCE_TIMEOUT_MS),
              );
            } finally {
              referenceCheckMs = performance.now() - startedAt;
            }
          },
          removeAfterReferenceCheck: async () => {
            const startedAt = performance.now();
            try {
              return await removePromotionalObjectAfterReferenceCheck(
                authorization.client,
                id,
                originalPathToClean,
                false,
              );
            } finally {
              storageRemoveMs = performance.now() - startedAt;
            }
          },
        });

        // Best-effort cleanup of the preview Storage object after the row has
        // been deleted. cleanupPreviewAfterDelete enforces fail-closed:
        // the preview is only removed when the reference check returns exactly
        // false. Failures here do not affect the DB delete outcome.
        const previewCleanupResult = await cleanupPreviewAfterDelete({
          rowDeleted: result.rowDeleted,
          previewPath: previewPathToClean,
          isPreviewReferenced: async () => {
            if (!previewPathToClean) return null;
            return isStoragePathReferenced(
              authorization.client,
              previewPathToClean,
            );
          },
          removePreview: async () => {
            if (!previewPathToClean) return false;
            return removeUnreferencedPreviewUpload(
              authorization.client,
              previewPathToClean,
            );
          },
        }).catch((previewCleanupError) => {
          console.warn("Promotional delete: preview cleanup helper threw unexpectedly.", {
            requestId,
            previewPath: previewPathToClean,
            error: previewCleanupError instanceof Error ? previewCleanupError.message : "unknown",
          });
          return { status: "remove-failed" } as const;
        });

        if (previewCleanupResult.status === "remove-failed") {
          console.warn("Promotional delete: preview Storage object could not be removed.", {
            requestId,
            previewPath: previewPathToClean,
          });
        }

        const logResult = {
          requestId,
          identityMs: identityMs === null ? null : Math.round(identityMs),
          membershipMs: membershipMs === null ? null : Math.round(membershipMs),
          authMs: Math.round(authMs),
          materialReadMs: Math.round(readMs),
          databaseDeleteMs: Math.round(deleteRowMs),
          referenceCheckMs: Math.round(referenceCheckMs),
          storageRemoveMs: Math.round(storageRemoveMs),
          totalMs: Math.round(performance.now() - totalStartedAt),
          outcome: result.status,
          ...(result.requiresInvestigation && result.rowDeleted === true ? { storagePath: originalPathToClean } : {}),
        };
        console.info("admin_promotional_delete_timing", logResult);

        send({
          type: "result",
          operation: {
            ...result,
            requestId,
            message: promotionalDeleteResultMessage(result),
            ...(result.requiresInvestigation && result.rowDeleted === true ? { storagePath: originalPathToClean } : {}),
          },
        });
      })().catch((error: unknown) => {
        console.error("admin_promotional_delete_unhandled", {
          requestId,
          totalMs: Math.round(performance.now() - totalStartedAt),
          error: error instanceof Error ? error.name : "unknown",
        });
        send({
          type: "result",
          operation: {
            status: "database-outcome-unknown",
            rowDeleted: "unknown",
            referenceCheck: "not-run",
            storageRemoval: "not-attempted",
            requiresInvestigation: true,
            requestId,
            message: "Status penghapusan belum dapat dipastikan. Silakan periksa status.",
          },
        });
      }).finally(() => {
        if (!clientDisconnected) {
          try { controller.close(); } catch { /* Client may have disconnected while the operation continued. */ }
        }
      });
    },
    cancel() {
      // A disconnected browser does not cancel an operation that may have already deleted the row.
      clientDisconnected = true;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Request-ID": requestId,
      "X-Accel-Buffering": "no",
    },
  });
}
