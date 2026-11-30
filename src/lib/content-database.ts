import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cacheTag } from "next/cache";
import { DEFAULT_SITE_CONTENT, type SiteContent } from "@/data/site-content";
import { calendarDesigns } from "@/data/collection";

const globalDatabase = globalThis as typeof globalThis & {
  abummaContentDatabase?: DatabaseSync;
};

function getDatabase() {
  if (globalDatabase.abummaContentDatabase) return globalDatabase.abummaContentDatabase;

  const databasePath = process.env.ABUMMA_DATABASE_PATH || join(process.cwd(), "data", "abumma.sqlite");
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA journal_mode = WAL;");
  database.exec(`
    CREATE TABLE IF NOT EXISTS site_content (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      content_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  database.prepare(
    "INSERT OR IGNORE INTO site_content (id, content_json, updated_at) VALUES (1, ?, ?)",
  ).run(JSON.stringify(DEFAULT_SITE_CONTENT), new Date().toISOString());
  globalDatabase.abummaContentDatabase = database;
  return database;
}

export function readSiteContent(): SiteContent {
  const row = getDatabase().prepare("SELECT content_json FROM site_content WHERE id = 1").get() as
    | { content_json: string }
    | undefined;

  if (!row?.content_json) return DEFAULT_SITE_CONTENT;

  try {
    const saved = JSON.parse(row.content_json) as Partial<SiteContent>;
    const savedProducts = Array.isArray(saved.products) ? saved.products : [];
    return {
      ...DEFAULT_SITE_CONTENT,
      ...saved,
      products: calendarDesigns.map((design, index) => ({
        ...DEFAULT_SITE_CONTENT.products[index],
        ...savedProducts.find((product) => product?.id === design.id),
        id: design.id,
      })),
    };
  } catch {
    return DEFAULT_SITE_CONTENT;
  }
}

export async function readCachedSiteContent(): Promise<SiteContent> {
  "use cache";
  cacheTag("abumma-site-content");
  return readSiteContent();
}

export function writeSiteContent(content: SiteContent) {
  getDatabase()
    .prepare("UPDATE site_content SET content_json = ?, updated_at = ? WHERE id = 1")
    .run(JSON.stringify(content), new Date().toISOString());
}
