/**
 * Crisp inline SVG miniature flags for the GT7 timing tower.
 * Returns raw SVG markup for imperative zero-overhead DOM updates as well as a React component.
 */
export function getFlagSvgMarkup(countryCode: string): string {
  const code = (countryCode || 'GB').toUpperCase();
  switch (code) {
    case 'JP':
      return `<rect width="18" height="12" fill="#f8fafc"/><circle cx="9" cy="6" r="3.4" fill="#dc2626"/>`;
    case 'GB':
      return `<rect width="18" height="12" fill="#1e3a8a"/><path d="M0 0L18 12M18 0L0 12" stroke="#ffffff" stroke-width="2.2"/><path d="M0 0L18 12M18 0L0 12" stroke="#dc2626" stroke-width="1"/><path d="M9 0V12M0 6H18" stroke="#ffffff" stroke-width="3.2"/><path d="M9 0V12M0 6H18" stroke="#dc2626" stroke-width="1.8"/>`;
    case 'DE':
      return `<rect width="18" height="4" y="0" fill="#111827"/><rect width="18" height="4" y="4" fill="#dc2626"/><rect width="18" height="4" y="8" fill="#facc15"/>`;
    case 'SG':
      return `<rect width="18" height="6" y="0" fill="#dc2626"/><rect width="18" height="6" y="6" fill="#f8fafc"/><circle cx="4.8" cy="3" r="1.9" fill="#f8fafc"/><circle cx="5.6" cy="3" r="1.6" fill="#dc2626"/>`;
    case 'BE':
      return `<rect width="6" height="12" x="0" fill="#111827"/><rect width="6" height="12" x="6" fill="#facc15"/><rect width="6" height="12" x="12" fill="#dc2626"/>`;
    case 'FR':
      return `<rect width="6" height="12" x="0" fill="#1d4ed8"/><rect width="6" height="12" x="6" fill="#f8fafc"/><rect width="6" height="12" x="12" fill="#dc2626"/>`;
    case 'IT':
      return `<rect width="6" height="12" x="0" fill="#15803d"/><rect width="6" height="12" x="6" fill="#f8fafc"/><rect width="6" height="12" x="12" fill="#dc2626"/>`;
    case 'ES':
      return `<rect width="18" height="3" y="0" fill="#dc2626"/><rect width="18" height="6" y="3" fill="#facc15"/><rect width="18" height="3" y="9" fill="#dc2626"/>`;
    case 'NL':
      return `<rect width="18" height="4" y="0" fill="#dc2626"/><rect width="18" height="4" y="4" fill="#f8fafc"/><rect width="18" height="4" y="8" fill="#1d4ed8"/>`;
    case 'BR':
      return `<rect width="18" height="12" fill="#15803d"/><polygon points="9,1.5 16.5,6 9,10.5 1.5,6" fill="#facc15"/><circle cx="9" cy="6" r="2.2" fill="#1d4ed8"/>`;
    case 'SE':
      return `<rect width="18" height="12" fill="#1d4ed8"/><rect x="5" width="2.4" height="12" fill="#facc15"/><rect y="4.8" width="18" height="2.4" fill="#facc15"/>`;
    case 'PL':
      return `<rect width="18" height="6" y="0" fill="#f8fafc"/><rect width="18" height="6" y="6" fill="#dc2626"/>`;
    case 'CH':
      return `<rect width="18" height="12" fill="#dc2626"/><rect x="7.8" y="2.4" width="2.4" height="7.2" fill="#f8fafc"/><rect x="5.4" y="4.8" width="7.2" height="2.4" fill="#f8fafc"/>`;
    case 'US':
      return `<rect width="18" height="12" fill="#b91c1c"/><rect y="2" width="18" height="1.5" fill="#f8fafc"/><rect y="5" width="18" height="1.5" fill="#f8fafc"/><rect y="8" width="18" height="1.5" fill="#f8fafc"/><rect width="8.5" height="6.5" fill="#1e3a8a"/>`;
    case 'KR':
      return `<rect width="18" height="12" fill="#f8fafc"/><circle cx="9" cy="6" r="2.8" fill="#dc2626"/><path d="M6.2 6A2.8 2.8 0 0 0 11.8 6Z" fill="#1d4ed8"/>`;
    case 'RO':
      return `<rect width="6" height="12" x="0" fill="#1d4ed8"/><rect width="6" height="12" x="6" fill="#facc15"/><rect width="6" height="12" x="12" fill="#dc2626"/>`;
    case 'AT':
      return `<rect width="18" height="4" y="0" fill="#dc2626"/><rect width="18" height="4" y="4" fill="#f8fafc"/><rect width="18" height="4" y="8" fill="#dc2626"/>`;
    case 'FI':
      return `<rect width="18" height="12" fill="#f8fafc"/><rect x="5" width="2.6" height="12" fill="#1e40af"/><rect y="4.7" width="18" height="2.6" fill="#1e40af"/>`;
    case 'NO':
      return `<rect width="18" height="12" fill="#dc2626"/><rect x="4.5" width="3.4" height="12" fill="#f8fafc"/><rect y="4.3" width="18" height="3.4" fill="#f8fafc"/><rect x="5.4" width="1.6" height="12" fill="#1e3a8a"/><rect y="5.2" width="18" height="1.6" fill="#1e3a8a"/>`;
    default:
      return `<rect width="18" height="12" fill="#334155"/><rect width="18" height="2" y="5" fill="#94a3b8"/>`;
  }
}

export function FlagIcon({
  country,
  className = 'w-[18px] h-[12px] shrink-0 rounded-[1px] ring-1 ring-black/40',
}: {
  country: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 18 12"
      className={className}
      aria-label={country}
      dangerouslySetInnerHTML={{ __html: getFlagSvgMarkup(country) }}
    />
  );
}
