export function SiteHeader({
  brandName,
  brandMark,
  ctaLabel,
  navHomeLabel,
  navCollectionLabel,
  navAboutLabel,
}: {
  brandName: string;
  brandMark: string;
  ctaLabel: string;
  navHomeLabel: string;
  navCollectionLabel: string;
  navAboutLabel: string;
}) {
  return (
    <header className="site-header">
      <a className="wordmark" href="#home" aria-label={`${brandName} home`}>
        <span className="wordmark__name">{brandMark}</span>
        <span className="wordmark__edition">{brandName}</span>
      </a>
      <nav className="desktop-nav" aria-label="Main navigation">
        <a href="#home">{navHomeLabel}</a>
        <a href="#collection">{navCollectionLabel}</a>
        <a href="#about">{navAboutLabel}</a>
      </nav>
      <a className="header-cta" href="#collection">{ctaLabel} <span aria-hidden="true">↗</span></a>
      <details className="mobile-nav">
        <summary aria-label="Open navigation menu"><span /><span /></summary>
        <nav className="mobile-nav__panel" aria-label="Mobile navigation">
          <a href="#home">{navHomeLabel}</a>
          <a href="#collection">{navCollectionLabel}</a>
          <a href="#about">{navAboutLabel}</a>
          <a className="mobile-nav__cta" href="#collection">{ctaLabel} <span aria-hidden="true">↗</span></a>
        </nav>
      </details>
    </header>
  );
}
