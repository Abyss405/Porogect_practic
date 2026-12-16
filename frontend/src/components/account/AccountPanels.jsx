import { useState } from 'react'
import { ArrowUpRight, Check, FileCheck2, X } from 'lucide-react'
import { api } from '../../services/api.js'

export function AdminUsers({ users, onRoleChanged }) {
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const visibleUsers = users.filter((item) => `${item.name} ${item.email}`.toLowerCase().includes(search.toLowerCase()))

  const updateRole = async (id, role) => {
    setBusy(true)
    setError('')
    try {
      await api(`/api/admin/users/${id}/role`, { method: 'PUT', body: JSON.stringify({ role }) })
      await onRoleChanged()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="account-list"><h3>Пользователи и роли</h3>
    <input className="admin-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по имени или email" />
    {error && <p className="form-error">{error}</p>}
    {visibleUsers.map((item) => <div className="account-item" key={item.id}>
      <span><b>{item.name}</b><small>{item.email}</small></span>
      <select className="role-select" value={item.role} disabled={busy} onChange={(event) => updateRole(item.id, event.target.value)}>
        <option value="user">Пользователь</option><option value="author">Автор</option><option value="moderator">Модератор</option><option value="admin">Администратор</option>
      </select>
    </div>)}
  </div>
}

export function AuthorApplications({ applications, onReview }) {
  const [comments, setComments] = useState({})
  const [busyId, setBusyId] = useState(null)

  const review = async (application, status) => {
    const comment = (comments[application.id] || '').trim()
    if (!comment) return
    setBusyId(application.id)
    try {
      if (await onReview(application.id, status, comment)) {
        setComments((current) => ({ ...current, [application.id]: '' }))
      }
    } finally {
      setBusyId(null)
    }
  }

  return applications.map((application) => (
    <div className="author-review-card" key={application.id}>
      <span>
        <b>{application.name} · {application.email}</b>
        <small>{application.message}</small>
        {application.portfolio_url && <a className="text-button" href={application.portfolio_url} target="_blank" rel="noreferrer">Открыть портфолио <ArrowUpRight size={13} /></a>}
      </span>
      <textarea
        aria-label={`Комментарий к заявке ${application.name}`}
        value={comments[application.id] || ''}
        onChange={(event) => setComments((current) => ({ ...current, [application.id]: event.target.value }))}
        placeholder="Добавьте комментарий или причину решения"
        maxLength={1500}
      />
      <div className="author-review-actions">
        <button disabled={!comments[application.id]?.trim() || busyId === application.id} onClick={() => review(application, 'approved')}><Check size={15} /> Одобрить</button>
        <button disabled={!comments[application.id]?.trim() || busyId === application.id} onClick={() => review(application, 'more_info')}><FileCheck2 size={15} /> Запросить сведения</button>
        <button disabled={!comments[application.id]?.trim() || busyId === application.id} onClick={() => review(application, 'rejected')}><X size={15} /> Отклонить</button>
      </div>
    </div>
  ))
}

