import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Box, Heart, ImagePlus, Star } from 'lucide-react'
import { getProjectCover, handleImageError } from '../../config/catalog.js'
import { formatPrice } from '../../utils/format.js'

export function CoverPicker({ name = 'coverFile', required = false, currentCover }) {
  const [preview, setPreview] = useState(currentCover || '')
  const objectUrl = useRef(null)

  useEffect(() => () => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
  }, [])

  const updatePreview = (event) => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    const file = event.target.files?.[0]
    objectUrl.current = file ? URL.createObjectURL(file) : null
    setPreview(objectUrl.current || currentCover || '')
  }

  return (
    <div className="cover-picker">
      <label className="form-stack cover-picker-label">
        <span>Картинка проекта · JPG, PNG или WebP · до 10 МБ {required && <b>обязательно</b>}</span>
        <input name={name} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" required={required} onChange={updatePreview} />
      </label>
      <div className="cover-preview">
        {preview ? <img src={preview} alt="Предпросмотр обложки VR-проекта" onError={handleImageError} /> : <span><ImagePlus size={22} /> Выберите картинку проекта</span>}
      </div>
    </div>
  )
}

export function ProjectCard({ project, onOpen, onToggleSave, saved }) {
  return (
    <article className="project-card">
      <button className="card-cover" onClick={() => onOpen(project)} aria-label={`Открыть проект «${project.title}»`}>
        <img src={getProjectCover(project)} alt="" loading="lazy" onError={handleImageError} />
        <span className="cover-shade" />
        <span className={`price-tag ${project.price ? 'paid' : ''}`}>{formatPrice(project.price)}</span>
        <span className="cover-action"><ArrowUpRight size={18} /></span>
      </button>
      <div className="card-content">
        <div className="eyebrow">{project.industry}<span>·</span>{project.model_format || project.platform}</div>
        <button className="card-title" onClick={() => onOpen(project)}>{project.title}</button>
        <p>{project.summary}</p>
        <div className="card-bottom">
          <span className="author-name"><Box size={13} /> {project.author_name}</span>
          <div className="card-meta">
            {project.polygon_count && <span className="poly-count">{new Intl.NumberFormat('ru-RU').format(project.polygon_count)} полиг.</span>}
            {project.reviews_count > 0 && <span className="rating"><Star size={13} fill="currentColor" /> {Number(project.average_rating).toFixed(1)}</span>}
            <button className={`icon-button save-button ${saved ? 'saved' : ''}`} onClick={() => onToggleSave(project.id)} aria-label={saved ? 'Убрать из избранного' : 'В избранное'}>
              <Heart size={17} fill={saved ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>
      </div>
    </article>
  )
}
