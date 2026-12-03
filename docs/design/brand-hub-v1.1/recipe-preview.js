const { h, icon } = window.Hub;

export function recipeImageUrl(value) {
  if (/^\/media\/recipes\/cutouts\/[a-z-]+\.webp$/.test(value || '')) return './recipe-ingredients/' + value.split('/').at(-1);
  if (/^\/media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|png|jpe?g|avif)$/i.test(value || '')) {
    // Existing formal recipes reference assets served by the consumer site.
    return window.Hub.consumerUrl?.(value) || value;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function recipePhoto(url, className, alt = '', fallbackIcon = 'product') {
  const source = recipeImageUrl(url);
  return '<span class="recipe-photo ' + className + '">' + icon(fallbackIcon, 18) +
    (source ? '<img src="' + h(source) + '" alt="' + h(alt) + '" decoding="async">' : '') + '</span>';
}

export function recipeTime(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours && hours + ' hr', rest && Number(rest.toPrecision(10)) + ' min'].filter(Boolean).join(' ');
}
