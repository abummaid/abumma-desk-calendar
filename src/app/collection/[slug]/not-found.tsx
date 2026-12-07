import Link from "next/link";
import styles from "./page.module.css";

export default function DesignNotFound() {
  return (
    <main className={styles.messagePage}>
      <header className={`${styles.header} ${styles.notFoundHeader}`}>
        <Link className={styles.wordmark} href="/" aria-label="Abumma Desk Calendar home">
          <span>ABUMMA</span>
          <small>DESK CALENDAR</small>
        </Link>
        <Link className={styles.headerCta} href="/#collection">Collection <span aria-hidden="true">↗</span></Link>
      </header>
      <section className={styles.messageBox} aria-labelledby="not-found-title">
        <p className={styles.eyebrow}>DESIGN DETAILS · 404</p>
        <h1 id="not-found-title">We couldn’t find the page you’re looking for.</h1>
        <p>Return to the collection to explore the available designs.</p>
        <Link className={styles.darkLink} href="/#collection">Back to collection <span aria-hidden="true">↗</span></Link>
      </section>
    </main>
  );
}
