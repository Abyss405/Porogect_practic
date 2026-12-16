export const categories = ['Все проекты', 'Обучение', 'Медицина', 'Архитектура', 'Промышленность', 'Инженерия', 'Образование', 'VR/AR', 'Симуляции', 'Игры']
export const industryOptions = ['Обучение', 'Медицина', 'Архитектура', 'Промышленность', 'Инженерия', 'Образование', 'VR/AR', 'Симуляции', 'Игры', 'Строительство', 'Транспорт', 'Другое']
export const typeOptions = ['Обучение / тренажёр', 'Виртуальный прототип', 'Демонстрация / презентация', 'Симуляция', 'Игра / развлечение']
export const platformOptions = ['PC VR', 'Meta Quest', 'WebXR', 'Android / iOS VR']
export const formatOptions = ['GLB', 'GLTF', 'FBX', 'OBJ', 'BLEND', 'STL', 'USD', 'USDZ', 'M3D', 'A3D', 'STEP', 'IGES', 'ZIP', '7Z', 'RAR']
export const osOptions = [['astra', 'Astra Linux'], ['alt', 'Alt Linux'], ['red', 'РЕД ОС']]
export const modeOptions = [['vr', 'VR-шлем'], ['fps', 'FPS-режим'], ['nettledesk', 'NettleDesk']]
export const lightingOptions = ['neutral', 'legacy', 'studio', 'forest', 'apartment', 'city', 'park', 'night']
export const licenseOptions = [
  ['free-attribution', 'Бесплатная с атрибуцией'],
  ['free-restricted', 'Бесплатная с ограничениями'],
  ['standard-paid', 'Стандартная платная'],
  ['editorial', 'Редакционная / некоммерческая'],
  ['cc0-1.0', 'CC0 1.0 · общественное достояние'],
  ['cc-by-4.0', 'CC-BY 4.0 · с указанием авторства'],
]

const localCovers = {
  'virtual-lab': '/images/cover-education.svg',
  'industrial-safety': '/images/cover-industry.svg',
  'architecture-tour': '/images/cover-architecture.svg',
  'anatomy-xr': '/images/cover-education.svg',
  'space-mission': '/images/cover-default.svg',
  'machine-simulator': '/images/cover-industry.svg',
}

export function getProjectCover(project) {
  if (localCovers[project.slug]) return localCovers[project.slug]
  if (typeof project.cover_url === 'string' &&
      (project.cover_url.startsWith('/images/') || /^\/api\/covers\/[\da-f-]{36}\.(?:jpe?g|png|webp)$/i.test(project.cover_url))) {
    return project.cover_url
  }
  return '/images/cover-default.svg'
}

export function handleImageError(event) {
  event.currentTarget.onerror = null
  event.currentTarget.src = '/images/cover-default.svg'
}
