import { useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowUpRight } from 'lucide-react'
import { api } from '../../services/api.js'
import { formatFileSize } from '../../utils/format.js'
import { formatOptions } from '../../config/catalog.js'

export function DownloadDialog({ modal, setModal, onSubmit }) {
  const file = modal.files.find((item) => item.id === Number(modal.fileId))
  const filename = modal.filename || modal.project.title

  return (
    <div className="new-project-content download-content">
      <div className="modal-kicker">СКАЧИВАНИЕ МОДЕЛИ</div>
      <h2>{modal.project.title}</h2>
      <form className="form-stack" onSubmit={onSubmit}>
        <label>Имя файла · до 80 символов
          <input
            name="filename"
            value={filename}
            maxLength="80"
            required
            onChange={(event) => setModal((current) => ({ ...current, filename: event.target.value }))}
          />
        </label>
        <label>Формат файла
          <select
            value={modal.fileId || ''}
            required
            onChange={(event) => setModal((current) => ({ ...current, fileId: Number(event.target.value) }))}
          >
            {modal.files.map((item) => <option value={item.id} key={item.id}>{item.format}</option>)}
          </select>
        </label>
        {file && <div className="download-file-info"><span>Размер файла</span><b>{formatFileSize(file.file_size)}</b><small>Исходное имя: {file.original_name}</small></div>}
        <p className="download-name-preview">Файл сохранится как <b>{filename || 'модель'}.{file?.format.toLowerCase() || '…'}</b></p>
        <button className="button button-dark full-button" disabled={!filename.trim() || !file}>Скачать модель <ArrowDownToLine size={17} /></button>
      </form>
    </div>
  )
}

export function AlternativeFormatUpload({ project, onSubmit }) {
  const [format, setFormat] = useState(formatOptions.find((item) => item !== project.model_format) || formatOptions[0])
  const availableFormats = formatOptions.filter((item) => item !== project.model_format)

  return (
    <form className="alternative-format-form" onSubmit={(event) => onSubmit(event, project.id, project.latest_version_id)}>
      <label>Добавить формат к версии {project.latest_version}
        <select name="format" value={format} onChange={(event) => setFormat(event.target.value)}>
          {availableFormats.map((item) => <option value={item} key={item}>{item}</option>)}
        </select>
      </label>
      <input name="file" type="file" accept={availableFormats.map((item) => `.${item.toLowerCase()}`).join(',')} required />
      <button className="button button-outline-dark">Загрузить формат</button>
    </form>
  )
}

export function PageModal({ slug }) {
  const [page, setPage] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api(`/api/pages/${slug}`).then(setPage).catch((requestError) => setError(requestError.message))
  }, [slug])
  return <div className="page-content"><div className="modal-kicker">VR CONCEPT ACADEMY</div><h2>{page?.title || 'Загрузка…'}</h2><p>{page?.text || error}</p><a className="button button-dark" href="mailto:academy@vrconcept.net">Связаться с нами <ArrowUpRight size={16} /></a></div>
}
