export function formatPrice(price) {
  return price ? `${new Intl.NumberFormat('ru-RU').format(price)} ₽` : 'Бесплатно'
}

export function russianPlural(value, one, few, many) {
  const number = Math.abs(Number(value)) % 100
  const last = number % 10
  if (number > 10 && number < 20) return many
  if (last > 1 && last < 5) return few
  if (last === 1) return one
  return many
}

export function formatFileSize(bytes) {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size < 0) return 'Размер не указан'
  if (size < 1024 * 1024) return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(size / 1024)} КБ`
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(size / (1024 * 1024))} МБ`
}

export function getModelFormat(filename) {
  return filename.split('.').pop().toUpperCase()
}
