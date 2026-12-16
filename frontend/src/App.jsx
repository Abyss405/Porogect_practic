import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleUserRound,
  Compass, Filter, Layers3, Menu, Search, ShieldCheck, ShoppingBag, Sparkles,
  X, Box, RotateCcw, Flag, FileCheck2, ChevronLeft, ChevronRight,
} from 'lucide-react'
import officialLogo from './logo/Property 1=горизонт. бирюз+бел.svg'
import { parseGlbMetrics } from './utils/glbMetrics.js'
import { createRequestId } from './utils/requestId.js'
import { legalDetails } from './config/legal.js'
import { CoverPicker, ProjectCard } from './components/catalog/CatalogCards.jsx'
import { AdminUsers, AuthorApplications } from './components/account/AccountPanels.jsx'
import { AlternativeFormatUpload, DownloadDialog, PageModal } from './components/projects/ProjectDialogs.jsx'
import { api } from './services/api.js'
import {
  categories, formatOptions, industryOptions, licenseOptions, lightingOptions,
  modeOptions, osOptions, platformOptions, typeOptions, getProjectCover, handleImageError,
} from './config/catalog.js'
import { formatPrice, getModelFormat, russianPlural } from './utils/format.js'

const WireframeViewer = lazy(() => import('./features/viewer/WireframeViewer.jsx'))

function App() {
  const [projects, setProjects] = useState([])
  const [stats, setStats] = useState({ projects: 0, industries: 0 })
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 })
  const [filters, setFilters] = useState(() => {
    const query = new URLSearchParams(location.search)
    return {
      search: query.get('search') || '',
      industry: query.get('industry') || '',
      type: query.get('type') || '',
      platform: query.get('platform') || '',
      format: query.get('format') || '',
      os: query.get('os') || '',
      mode: query.get('mode') || '',
      price: query.get('price') || '',
      license: query.get('license') || '',
      minPolygons: query.get('minPolygons') || '',
      maxPolygons: query.get('maxPolygons') || '',
      pbr: query.get('pbr') || '',
      animation: query.get('animation') || '',
      sort: query.get('sort') || 'relevance',
      page: query.get('page') || '',
    }
  })
  const [loading, setLoading] = useState(true)
  const [reloadIndex, setReloadIndex] = useState(0)
  const [error, setError] = useState('')
  const [user, setUser] = useState(null)
  const [modal, setModal] = useState(null)
  const [authLegalPage, setAuthLegalPage] = useState(null)
  const [accountTab, setAccountTab] = useState('library')
  const [toast, setToast] = useState('')
  const [cookieConsent, setCookieConsent] = useState(() => {
    try { return localStorage.getItem('vr-cookie-consent') } catch { return null }
  })
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(localStorage.getItem('vr-saved') || '[]') } catch { return [] }
  })
  const [mobileMenu, setMobileMenu] = useState(false)
  const [licenses, setLicenses] = useState([])
  const viewerRef = useRef(null)
  const viewerShellRef = useRef(null)
  const [viewerReady, setViewerReady] = useState(false)
  const [glbMetrics, setGlbMetrics] = useState(null)
  const [purchaseBusy, setPurchaseBusy] = useState(false)

  const queryString = useMemo(() => {
    const params = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => value && value !== 'relevance' && params.set(key, value))
    return params.toString()
  }, [filters])

  useEffect(() => {
    const url = queryString ? `?${queryString}` : location.pathname
    history.replaceState(null, '', url)
    let active = true
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const data = await api(`/api/projects?${queryString}`)
        if (active) {
          setProjects(data.projects)
          setStats(data.stats)
          setPagination(data.pagination || { page: 1, pages: 1, total: data.projects.length })
          setError('')
        }
      } catch (requestError) {
        if (active) setError(`${requestError.message} Убедитесь, что сервер и PostgreSQL запущены.`)
      } finally {
        if (active) setLoading(false)
      }
    }, filters.search ? 250 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [queryString, filters.search, reloadIndex])

  useEffect(() => {
    api('/api/licenses').then((data) => setLicenses(data.licenses)).catch((requestError) => setToast(requestError.message))
  }, [])

  useEffect(() => {
    if (modal?.type !== 'project' || !modal.project.preview_model_path || modal.wireframe || viewerReady) return undefined
    let active = true
    import('@google/model-viewer')
      .then(() => { if (active) setViewerReady(true) })
      .catch((requestError) => { if (active) setToast(`Не удалось загрузить 3D-просмотр: ${requestError.message}`) })
    return () => { active = false }
  }, [modal, viewerReady])

  useEffect(() => {
    const previewPath = modal?.type === 'project' ? modal.project.preview_model_path : null
    if (!previewPath) {
      setGlbMetrics(null)
      return undefined
    }
    const controller = new AbortController()
    setGlbMetrics(null)
    fetch(`/api/previews/${encodeURIComponent(previewPath)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Не удалось загрузить GLB для подсчёта геометрии.')
        return response.arrayBuffer()
      })
      .then(parseGlbMetrics)
      .then(setGlbMetrics)
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') setToast(requestError.message)
      })
    return () => controller.abort()
  }, [modal?.type, modal?.project?.preview_model_path])

  useEffect(() => {
    try {
      localStorage.removeItem('vr-token')
      localStorage.removeItem('vr-user')
    } catch (requestError) {
      setToast(`Не удалось удалить старые данные авторизации: ${requestError.message}`)
    }
    api('/api/me').then((data) => setUser(data.user)).catch(() => setUser(null))
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (modal?.type !== 'auth') setAuthLegalPage(null)
  }, [modal?.type])

  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        document.querySelector('.search-field input')?.focus()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value, ...(key === 'page' ? {} : { page: '' }) }))
  const setCategory = (category) => setFilters((current) => ({
    ...current, industry: category === 'Все проекты' ? '' : category, page: '',
  }))
  const toggleSaved = (id) => {
    const next = saved.includes(id) ? saved.filter((item) => item !== id) : [...saved, id]
    setSaved(next)
    localStorage.setItem('vr-saved', JSON.stringify(next))
    if (!user) setToast('Избранное сохранено в этом браузере.')
  }
  const saveCookieConsent = (choice) => {
    try {
      localStorage.setItem('vr-cookie-consent', choice)
      setCookieConsent(choice)
    } catch (requestError) {
      setToast(`Не удалось сохранить выбор cookies: ${requestError.message}`)
    }
  }
  const reopenCookieConsent = () => {
    try {
      localStorage.removeItem('vr-cookie-consent')
      setCookieConsent(null)
    } catch (requestError) {
      setToast(`Не удалось открыть настройки cookies: ${requestError.message}`)
    }
  }

  const showProject = async (project) => {
    try {
      const data = await api(`/api/projects/${project.slug}`)
      setModal({ type: 'project', project: data.project, related: data.related, license: data.license, latestVersion: data.latestVersion, reviews: data.reviews, acceptLicense: false, lightingIndex: 0 })
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const startProjectSubmission = () => {
    if (!user) return setModal({ type: 'auth', mode: 'login' })
    if (['author', 'moderator', 'admin'].includes(user.role)) return setModal({ type: 'new-project' })
    setModal({ type: 'author-application' })
  }

  const openAccount = async () => {
    if (!user) return setModal({ type: 'auth', mode: 'login' })
    try {
      const data = await api('/api/me')
      setAccountTab(['moderator', 'admin'].includes(data.user.role) ? 'moderation' : 'library')
      const queue = ['moderator', 'admin'].includes(data.user.role) ? await api('/api/admin/projects') : { projects: [] }
      const users = data.user.role === 'admin' ? await api('/api/admin/users') : { users: [] }
      const applications = data.user.role === 'admin' ? await api('/api/admin/author-applications') : { applications: [] }
      const complaints = ['moderator', 'admin'].includes(data.user.role) ? await api('/api/admin/complaints') : { complaints: [] }
      const report = data.user.role === 'admin' ? await api('/api/admin/reports') : { report: null }
      setModal({
        type: 'account', data, queue: queue.projects, users: users.users,
        applications: applications.applications, complaints: complaints.complaints, report: report.report,
      })
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const handleDownload = async (project, versionId) => {
    if (!user) return setModal({ type: 'auth', mode: 'login' })
    try {
      if (!versionId && Number(project.price) === 0) {
        if (!modal?.acceptLicense) return setToast('Подтвердите принятие лицензии перед получением модели.')
        const accepted = await api(`/api/projects/${project.id}/license`, {
          method: 'POST', body: JSON.stringify({ acceptLicense: true }),
        })
        setToast(accepted.message)
      }
      const currentVersionId = versionId || modal?.latestVersion?.id
      if (!currentVersionId) return setToast('Для модели ещё не загружен файл.')
      const options = await api(`/api/projects/${project.id}/download-options?versionId=${currentVersionId}`)
      setModal({
        type: 'download',
        project,
        versionId: currentVersionId,
        files: options.files,
        fileId: options.files[0]?.id,
        filename: project.slug || project.title,
      })
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const submitDownload = async (event) => {
    event.preventDefault()
    const { project, versionId, fileId } = modal
    const form = new FormData(event.currentTarget)
    try {
      const { downloadUrl } = await api(`/api/projects/${project.id}/download`, {
        method: 'POST',
        body: JSON.stringify({ versionId, fileId: Number(fileId), filename: form.get('filename') }),
      })
      const link = document.createElement('a')
      link.href = downloadUrl
      link.rel = 'noreferrer'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setModal(null)
      setToast('Загрузка началась.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const handlePurchase = async (project) => {
    if (!user) return setModal({ type: 'auth', mode: 'login' })
    if (!modal?.acceptLicense) return setToast('Подтвердите принятие лицензии перед покупкой.')
    if (purchaseBusy) return
    const amount = Number(project.price)
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000) {
      return setToast('Тестовая покупка доступна только для модели с ценой от 1 до 100 000 000 ₽.')
    }
    setPurchaseBusy(true)
    try {
      const result = await api(`/api/projects/${project.id}/purchase`, {
        method: 'POST',
        body: JSON.stringify({
          acceptLicense: true,
          amount,
          requestId: createRequestId(),
        }),
      })
      setToast(result.message)
      const refreshed = await api(`/api/projects/${project.slug}`)
      setModal({
        type: 'project', project: refreshed.project, related: refreshed.related, license: refreshed.license,
        latestVersion: refreshed.latestVersion, reviews: refreshed.reviews, lightingIndex: 0,
        purchased: Number(project.price) > 0, acceptLicense: false,
      })
    } catch (requestError) {
      setToast(requestError.message)
    } finally {
      setPurchaseBusy(false)
    }
  }

  const downloadLicense = async (acceptanceId) => {
    try {
      const file = await api(`/api/me/license-acceptances/${acceptanceId}`)
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = `license-acceptance-${acceptanceId}.txt`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const submitAuth = async (event, mode) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = Object.fromEntries(form.entries())
    if (mode === 'register') {
      payload.termsAccepted = form.get('termsAccepted') === 'on'
      payload.personalDataConsent = form.get('personalDataConsent') === 'on'
    }
    try {
      const result = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify(payload) })
      setUser(result.user)
      setModal(null)
      setToast(mode === 'register' ? 'Аккаунт создан. Добро пожаловать!' : 'Вы вошли в аккаунт.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const submitProject = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const fields = Object.fromEntries(form.entries())
    const coverFile = form.get('coverFile')
    const modelFile = form.get('modelFile')
    const previewFile = form.get('previewFile')
    for (const key of ['coverFile', 'modelFile', 'previewFile']) delete fields[key]
    if (coverFile.size > 10 * 1024 * 1024) return setToast('Картинка должна быть не больше 10 МБ.')
    if (modelFile.size > 2 * 1024 * 1024 * 1024) return setToast('Файл модели должен быть не больше 2 ГБ.')
    if (previewFile.size > 100 * 1024 * 1024) return setToast('GLB-превью должно быть не больше 100 МБ.')
    let createdProject = null
    try {
      const result = await api('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          ...fields,
          price: Number(fields.price || 0),
          vertexCount: fields.vertexCount ? Number(fields.vertexCount) : null,
          polygonCount: fields.polygonCount ? Number(fields.polygonCount) : null,
          textureCount: fields.textureCount ? Number(fields.textureCount) : null,
          tags: fields.tags ? fields.tags.split(',').map((tag) => tag.trim()).filter(Boolean) : [],
          hasPbr: form.has('hasPbr'),
          hasUv: form.has('hasUv'),
          hasAnimation: form.has('hasAnimation'),
          hasRig: form.has('hasRig'),
          isVrOptimized: form.has('isVrOptimized'),
          compatibility: {
            blender: form.has('compatibleBlender'),
            unity: form.has('compatibleUnity'),
            vrConcept: form.has('compatibleVrConcept'),
            astraLinux: form.has('compatibleAstra'),
            altLinux: form.has('compatibleAlt'),
            redOs: form.has('compatibleRedOs'),
            vrMode: form.has('modeVr'),
            fpsMode: form.has('modeFps'),
            nettleDesk: form.has('modeNettleDesk'),
          },
          rightsConfirmed: form.has('rightsConfirmed'),
          contents: fields.contents ? fields.contents.split(',').map((item) => item.trim()).filter(Boolean) : [],
          demoUrl: fields.demoUrl || '',
          ageRating: fields.ageRating || '0+',
          allowDonation: form.has('allowDonation'),
        }),
      })
      createdProject = result.project
      const image = new FormData()
      image.append('image', coverFile)
      await api(`/api/projects/${result.project.id}/cover`, { method: 'PUT', body: image })
      const model = new FormData()
      model.append('file', modelFile)
      await api(`/api/projects/${result.project.id}/file`, { method: 'PUT', body: model })
      const preview = new FormData()
      preview.append('file', previewFile)
      await api(`/api/projects/${result.project.id}/preview`, { method: 'PUT', body: preview })
      setToast(result.project.status === 'published' ? 'Проект опубликован.' : 'Проект отправлен на модерацию.')
      const account = await api('/api/me')
      const queue = ['moderator', 'admin'].includes(account.user.role) ? await api('/api/admin/projects') : { projects: [] }
      const users = account.user.role === 'admin' ? await api('/api/admin/users') : { users: [] }
      setModal({ type: 'account', data: account, queue: queue.projects, users: users.users, applications: [], complaints: [], report: null })
    } catch (requestError) {
      setToast(requestError.message)
      if (createdProject) {
        try {
          const account = await api('/api/me')
          setModal({ type: 'account', data: account, queue: [], users: [], applications: [], complaints: [], report: null })
          setToast(`Карточка создана. Не все файлы загрузились: ${requestError.message}. Загрузите недостающие файлы из кабинета.`)
        } catch (accountError) {
          setToast(`${requestError.message} Карточка создана; не удалось открыть кабинет: ${accountError.message}`)
        }
      }
    }
  }

  const uploadFile = async (event, projectId) => {
    const file = event.target.files?.[0]
    if (!file) return
    const body = new FormData()
    body.append('file', file)
    try {
      const result = await api(`/api/projects/${projectId}/file`, { method: 'PUT', body })
      setToast(result.message)
      const data = await api('/api/me')
      setModal((current) => ({ ...current, data }))
    } catch (requestError) {
      setToast(requestError.message)
    } finally {
      event.target.value = ''
    }
  }

  const uploadPreview = async (event, projectId) => {
    const file = event.target.files?.[0]
    if (!file) return
    const body = new FormData()
    body.append('file', file)
    try {
      const result = await api(`/api/projects/${projectId}/preview`, { method: 'PUT', body })
      setToast(result.message)
      setReloadIndex((value) => value + 1)
    } catch (requestError) {
      setToast(requestError.message)
    } finally {
      event.target.value = ''
    }
  }

  const uploadCover = async (event, projectId) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      setToast('Картинка должна быть не больше 10 МБ.')
      event.target.value = ''
      return
    }
    const body = new FormData()
    body.append('image', file)
    try {
      const result = await api(`/api/projects/${projectId}/cover`, { method: 'PUT', body })
      const data = await api('/api/me')
      setModal((current) => ({ ...current, data }))
      setToast(result.message)
    } catch (requestError) {
      setToast(requestError.message)
    } finally {
      event.target.value = ''
    }
  }

  const uploadAlternativeFormat = async (event, projectId, versionId) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) return setToast('Выберите файл дополнительного формата.')
    if (file.size > 2 * 1024 * 1024 * 1024) return setToast('Файл модели должен быть не больше 2 ГБ.')
    if (getModelFormat(file.name) !== form.get('format')) return setToast('Формат файла должен совпадать с выбранным.')
    const body = new FormData()
    body.append('file', file)
    try {
      const result = await api(`/api/projects/${projectId}/versions/${versionId}/files`, { method: 'POST', body })
      const data = await api('/api/me')
      setModal((current) => ({ ...current, data }))
      setToast(result.message)
    } catch (requestError) {
      setToast(requestError.message)
    } finally {
      formElement.reset()
    }
  }

  const resubmitProject = async (projectId) => {
    try {
      const result = await api(`/api/projects/${projectId}/resubmit`, { method: 'POST', body: '{}' })
      setToast(result.message)
      const data = await api('/api/me')
      setModal({ ...modal, data })
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const moderate = async (projectId, status) => {
    const comment = ['revisions', 'archived', 'hidden'].includes(status)
      ? window.prompt(status === 'revisions' ? 'Какие исправления нужны автору?' : 'Укажите основание решения:')
      : ''
    if (comment === null) return
    if (status === 'revisions' && !comment.trim()) return setToast('Для запроса исправлений укажите замечания.')
    try {
      await api(`/api/admin/projects/${projectId}/status`, {
        method: 'PATCH', body: JSON.stringify({ status, comment }),
      })
      const [data, queue] = await Promise.all([api('/api/me'), api('/api/admin/projects')])
      const users = data.user.role === 'admin' ? await api('/api/admin/users') : { users: [] }
      setModal({ type: 'account', data, queue: queue.projects, users: users.users, applications: modal.applications || [], complaints: modal.complaints || [], report: modal.report || null })
      setToast(status === 'published' ? 'Модель опубликована.' : status === 'revisions' ? 'Замечания отправлены автору.' : 'Модель скрыта или архивирована.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const submitReview = async (event, projectId) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await api(`/api/projects/${projectId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: Number(form.get('rating')), body: form.get('body') }),
      })
      const refreshed = await api(`/api/projects/${modal.project.slug}`)
      setModal({
        ...modal, project: refreshed.project, related: refreshed.related, license: refreshed.license,
        latestVersion: refreshed.latestVersion, reviews: refreshed.reviews,
      })
      setToast('Спасибо за отзыв!')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const submitAuthorApplication = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await api('/api/author-applications', {
        method: 'POST', body: JSON.stringify(Object.fromEntries(form.entries())),
      })
      const data = await api('/api/me')
      setModal({ type: 'account', data, queue: [], users: [], applications: [], complaints: [], report: null })
      setToast('Заявка на статус автора отправлена.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const reviewAuthorApplication = async (id, status, comment) => {
    try {
      await api(`/api/admin/author-applications/${id}`, {
        method: 'PATCH', body: JSON.stringify({ status, comment }),
      })
      const applications = await api('/api/admin/author-applications')
      setModal({ ...modal, applications: applications.applications })
      setToast(status === 'approved' ? 'Заявка одобрена, права автора выданы.' : 'Решение по заявке сохранено.')
      return true
    } catch (requestError) {
      setToast(requestError.message)
      return false
    }
  }

  const reviewComplaint = async (id, status, hideModel) => {
    try {
      await api(`/api/admin/complaints/${id}`, {
        method: 'PATCH', body: JSON.stringify({ status, hideModel }),
      })
      const complaints = await api('/api/admin/complaints')
      setModal({ ...modal, complaints: complaints.complaints })
      setToast('Решение по жалобе сохранено и зарегистрировано.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const submitComplaint = async (event, projectId) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await api(`/api/projects/${projectId}/complaints`, {
        method: 'POST', body: JSON.stringify(Object.fromEntries(form.entries())),
      })
      setModal(null)
      setToast('Жалоба передана модераторам.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  const signOut = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' })
      setUser(null)
      setModal(null)
      setToast('Вы вышли из аккаунта.')
    } catch (requestError) {
      setToast(requestError.message)
    }
  }

  return (
    <div className="site-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Академия VR Concept — главная">
          <img className="brand-logo" src={officialLogo} alt="VR Concept" />
        </a>
        <button className="menu-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Открыть меню"><Menu /></button>
        <nav className={mobileMenu ? 'nav-links open' : 'nav-links'}>
          <a className="nav-active" href="#catalog" onClick={() => setMobileMenu(false)}>3D-каталог</a>
          <a href="#categories" onClick={() => setMobileMenu(false)}>Категории</a>
          <a href="#about" onClick={() => setModal({ type: 'page', slug: 'about' })}>О проекте</a>
          <a href="#author" onClick={() => setMobileMenu(false)}>Авторам</a>
        </nav>
        <div className="top-actions">
          <button className="header-account" onClick={openAccount}><CircleUserRound size={17} /> {user ? user.name : 'Войти'}</button>
          <button className="header-cta" onClick={startProjectSubmission}>Стать автором <ArrowUpRight size={15} /></button>
        </div>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <img className="hero-image" src="/images/hero-vr-concept.svg" alt="" onError={handleImageError} />
          <div className="hero-grid" />
          <div className="hero-content">
            <div className="hero-kicker"><span className="pulse-dot" /> VR CONCEPT · 3D ASSET MARKETPLACE</div>
            <h1 id="hero-title">Ваша следующая<br />VR-среда <em>здесь.</em></h1>
            <p>Изучайте VR-проекты, запускайте демо, проверяйте лицензию и технические характеристики прямо в браузере.</p>
            <div className="hero-buttons">
              <a href="#catalog" className="button button-lime">Открыть каталог <ArrowRight size={17} /></a>
              <button className="button button-outline" onClick={startProjectSubmission}>Стать автором <ArrowUpRight size={15} /></button>
            </div>
            <div className="hero-categories" id="categories">
              {categories.slice(1, 5).map((category, index) => (
                <button key={category} onClick={() => { setCategory(category); document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }) }}>
                  <span className={`category-icon icon-${index}`}><Layers3 size={17} /></span>{category}<ArrowUpRight size={13} />
                </button>
              ))}
            </div>
          </div>
          <div className="hero-note"><span>3D / VR</span><span className="note-line" /> ОТКРЫВАЙТЕ МОДЕЛИ В 3D</div>
        </section>

        <section className="intro-strip" id="about">
          <div className="strip-copy"><span className="strip-star"><Sparkles size={18} /></span><span>VR-проекты для реальных задач.<br /><b>Демо, лицензии и версии — прозрачно.</b></span></div>
          <div className="strip-stat"><b>{stats.projects || '—'}</b><span>VR-проектов</span></div>
          <div className="strip-stat"><b>{stats.industries || '—'}</b><span>категорий</span></div>
          <button className="strip-link" onClick={() => setModal({ type: 'page', slug: 'about' })}>Как работает <ArrowRight size={17} /></button>
        </section>

        <section className="catalog-section" id="catalog">
          <div className="section-heading">
            <div><div className="section-kicker">ВИТРИНА VR-ПРОЕКТОВ</div><h2>Найдите свой VR-проект<span className="lime-dot">.</span></h2></div>
            <p>Модерация каждого проекта, понятные лицензии,<br />демо и интерактивный просмотр.</p>
          </div>

          <div className="category-tabs" role="tablist" aria-label="Категории проектов">
            {categories.map((category, index) => {
              const active = (category === 'Все модели' && !filters.industry) || filters.industry === category
              return <button key={category} className={active ? 'active' : ''} onClick={() => setCategory(category)}>
                {index === 0 ? <Compass size={15} /> : null}{category}
              </button>
            })}
          </div>

          <div className="catalog-toolbar">
            <label className="search-field"><Search size={19} /><input value={filters.search} onChange={(event) => updateFilter('search', event.target.value)} placeholder="Поиск по названию, автору, тегам..." /><kbd>⌘ K</kbd></label>
            <div className="toolbar-selects">
              <label className="select-wrap"><Filter size={15} /><select value={filters.industry} onChange={(event) => updateFilter('industry', event.target.value)}><option value="">Все отрасли</option>{industryOptions.map((option) => <option key={option}>{option}</option>)}</select><ChevronDown size={14} /></label>
              <label className="select-wrap"><select value={filters.platform} onChange={(event) => updateFilter('platform', event.target.value)}><option value="">Все платформы</option>{platformOptions.map((option) => <option key={option}>{option}</option>)}</select><ChevronDown size={14} /></label>
              <label className="select-wrap"><select value={filters.type} onChange={(event) => updateFilter('type', event.target.value)}><option value="">Все типы</option>{typeOptions.map((option) => <option key={option}>{option}</option>)}</select><ChevronDown size={14} /></label>
              <label className="select-wrap"><select value={filters.format} onChange={(event) => updateFilter('format', event.target.value)}><option value="">Любой формат</option>{formatOptions.map((option) => <option key={option}>{option}</option>)}</select><ChevronDown size={14} /></label>
              <label className="select-wrap"><select value={filters.license} onChange={(event) => updateFilter('license', event.target.value)}><option value="">Любая лицензия</option>{licenseOptions.map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select><ChevronDown size={14} /></label>
              <div className="select-wrap polygon-range"><span>Полигоны</span><input aria-label="Полигоны от" type="number" min="0" placeholder="от" value={filters.minPolygons} onChange={(event) => updateFilter('minPolygons', event.target.value)} /><span>—</span><input aria-label="Полигоны до" type="number" min="0" placeholder="до" value={filters.maxPolygons} onChange={(event) => updateFilter('maxPolygons', event.target.value)} /></div>
              <label className="select-wrap"><select value={filters.os} onChange={(event) => updateFilter('os', event.target.value)}><option value="">Любая ОС</option>{osOptions.map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select><ChevronDown size={14} /></label>
              <label className="select-wrap"><select value={filters.mode} onChange={(event) => updateFilter('mode', event.target.value)}><option value="">Любой режим</option>{modeOptions.map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select><ChevronDown size={14} /></label>
              <label className="select-wrap"><select value={filters.price} onChange={(event) => updateFilter('price', event.target.value)}><option value="">Любая цена</option><option value="free">Бесплатно</option><option value="paid">Платные</option></select><ChevronDown size={14} /></label>
              <label className="select-wrap filter-check"><input type="checkbox" checked={filters.pbr === 'true'} onChange={(event) => updateFilter('pbr', event.target.checked ? 'true' : '')} /><span>PBR</span></label>
              <label className="select-wrap filter-check"><input type="checkbox" checked={filters.animation === 'true'} onChange={(event) => updateFilter('animation', event.target.checked ? 'true' : '')} /><span>Анимация</span></label>
              <label className="select-wrap sort-select"><span>Сортировка</span><select value={filters.sort} onChange={(event) => updateFilter('sort', event.target.value)}><option value="relevance">По релевантности</option><option value="new">Сначала новые</option><option value="downloads">По скачиваниям</option><option value="title">По алфавиту</option><option value="price">Сначала дешевле</option></select><ChevronDown size={14} /></label>
            </div>
          </div>
          <div className="results-caption"><span>{loading ? 'Обновляем каталог…' : `${pagination.total} ${pagination.total === 1 ? 'модель' : 'моделей'}`}</span><button onClick={() => setFilters({ search: '', industry: '', type: '', platform: '', format: '', os: '', mode: '', license: '', minPolygons: '', maxPolygons: '', price: '', pbr: '', animation: '', sort: 'relevance', page: '' })}>Сбросить фильтры <X size={13} /></button></div>

          {error ? <div className="state-box error-box"><ShieldCheck size={24} /><b>Каталог пока недоступен</b><span>{error}</span><button className="button button-dark" onClick={() => setReloadIndex((value) => value + 1)}>Повторить попытку</button></div>
            : loading ? <div className="loading-grid">{[1, 2, 3].map((item) => <div className="skeleton" key={item} />)}</div>
              : projects.length ? <div className="project-grid">
                {projects.map((project) => <ProjectCard key={project.id} project={project} onOpen={showProject} onToggleSave={toggleSaved} saved={saved.includes(project.id)} />)}
              </div> : <div className="state-box"><Search size={25} /><b>Ничего не нашлось</b><span>Попробуйте изменить запрос или сбросить фильтры.</span><button className="button button-dark" onClick={() => setFilters({ search: '', industry: '', type: '', platform: '', format: '', os: '', mode: '', license: '', minPolygons: '', maxPolygons: '', price: '', pbr: '', animation: '', sort: 'relevance', page: '' })}>Показать все модели</button></div>}
          {!loading && pagination.pages > 1 && <div className="pagination">
            <button disabled={pagination.page <= 1} onClick={() => updateFilter('page', String(pagination.page - 1))}><ChevronLeft size={17} /> Назад</button>
            <span>Страница {pagination.page} из {pagination.pages}</span>
            <button disabled={pagination.page >= pagination.pages} onClick={() => updateFilter('page', String(pagination.page + 1))}>Дальше <ChevronRight size={17} /></button>
          </div>}
        </section>

        <section className="author-cta" id="author">
          <div className="cta-orbit orbit-one" /><div className="cta-orbit orbit-two" />
          <div className="cta-icon"><Sparkles size={20} /></div>
          <div><div className="section-kicker">СООБЩЕСТВО VR CONCEPT</div><h2>Создаёте VR-проекты?</h2><p>Подайте заявку автора, добавьте демонстрационный проект, превью и исходные файлы. После проверки работа попадёт в каталог.</p></div>
          <button className="button button-lime" onClick={startProjectSubmission}>Стать автором <ArrowRight size={17} /></button>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-top">
          <a className="brand footer-brand" href="#"><img className="brand-logo" src={officialLogo} alt="VR Concept" /></a>
          <p>3D-модели для обучения,<br />проектирования и XR.</p>
          <div className="footer-requisites">
            {legalDetails.companyName && <b>{legalDetails.companyName}</b>}
            {(legalDetails.inn || legalDetails.ogrn) && <span>{[
              legalDetails.inn && `ИНН: ${legalDetails.inn}`,
              legalDetails.ogrn && `ОГРН: ${legalDetails.ogrn}`,
            ].filter(Boolean).join(' · ')}</span>}
            {legalDetails.address && <span>{legalDetails.address}</span>}
          </div>
          <div className="footer-socials"><a href="https://t.me/vrconcept">TG</a><a href="https://vk.com/vr_concept">VK</a><a href="https://rutube.ru/channel/25986992/">RT</a><a href="https://dzen.ru/vr_concept">DZ</a></div>
          {legalDetails.email && <a className="footer-email" href={`mailto:${legalDetails.email}`}>{legalDetails.email} <ArrowUpRight size={15} /></a>}
        </div>
        <div className="footer-bottom">
          <span>© VR Concept, {new Date().getFullYear()}. Все права защищены</span>
          <div><button onClick={() => setModal({ type: 'page', slug: 'offer' })}>Оферта</button><button onClick={() => setModal({ type: 'page', slug: 'privacy' })}>Политика обработки ПДн</button><button onClick={() => setModal({ type: 'page', slug: 'moderation' })}>Правила модерации</button><button onClick={reopenCookieConsent}>Настройки cookies</button></div>
          {legalDetails.email && <a href={`mailto:${legalDetails.email}`}>{legalDetails.email}</a>}
        </div>
      </footer>

      {modal && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setModal(null)}>
        <div className={`modal-panel ${modal.type === 'project' ? 'project-modal' : ''}`} role="dialog" aria-modal="true">
          <button className="modal-close" onClick={() => setModal(null)} aria-label="Закрыть"><X size={20} /></button>
          {modal.type === 'auth' && <div className="auth-content">
            <div className="modal-kicker">VR CONCEPT ACADEMY</div><h2>{modal.mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</h2><p>Войдите, чтобы сохранять проекты и управлять загрузками.</p>
            <form className="form-stack" onSubmit={(event) => submitAuth(event, modal.mode)}>
              {modal.mode === 'register' && <label>Ваше имя<input name="name" autoComplete="name" required maxLength="100" placeholder="Например, Анна" /></label>}
              <label>Email<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label>
              <label>Пароль<input name="password" type="password" autoComplete={modal.mode === 'login' ? 'current-password' : 'new-password'} required minLength="10" placeholder="Не менее 10 символов" /></label>
              {modal.mode === 'register' && <div className="registration-consents">
                <label><input name="termsAccepted" type="checkbox" required /> Я принимаю условия использования сервиса.</label>
                <button type="button" className="text-button" onClick={() => setAuthLegalPage('offer')}>Читать условия использования</button>
                <label><input name="personalDataConsent" type="checkbox" required /> Я даю согласие на обработку персональных данных в соответствии с Политикой конфиденциальности.</label>
                <button type="button" className="text-button" onClick={() => setAuthLegalPage('privacy')}>Читать о персональных данных</button>
              </div>}
              <button className="button button-dark full-button">{modal.mode === 'login' ? 'Войти в аккаунт' : 'Зарегистрироваться'} <ArrowRight size={17} /></button>
            </form>
            <button className="text-button auth-switch" onClick={() => setModal({ ...modal, mode: modal.mode === 'login' ? 'register' : 'login' })}>{modal.mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}</button>
          </div>}

          {modal.type === 'project' && <div className="project-detail">
            <div className="detail-cover">
              {modal.project.preview_model_path && viewerReady
                ? <div className="viewer-shell" ref={viewerShellRef}>
                  {modal.wireframe
                    ? <Suspense fallback={<span className="viewer-loading">Загружаем режим сетки…</span>}><WireframeViewer src={`/api/previews/${modal.project.preview_model_path}`} /></Suspense>
                    : <model-viewer
                      ref={viewerRef}
                      src={`/api/previews/${modal.project.preview_model_path}`}
                      alt={`3D-модель «${modal.project.title}»`}
                      camera-controls
                      touch-action="pan-y"
                      auto-rotate={Boolean(modal.autoRotate)}
                      shadow-intensity="1"
                      exposure="1"
                      environment-image={lightingOptions[modal.lightingIndex || 0]}
                    />}
                  <div className="viewer-actions">
                    {!modal.wireframe && <>
                      <button onClick={() => viewerRef.current?.resetTurntableRotation()} title="Сбросить обзор"><RotateCcw size={16} /></button>
                      <button onClick={() => setModal({ ...modal, autoRotate: !modal.autoRotate })} title="Включить вращение">360°</button>
                      <button onClick={() => setModal({ ...modal, lightingIndex: ((modal.lightingIndex || 0) + 1) % lightingOptions.length })} title={`Сменить студийное освещение (${lightingOptions[modal.lightingIndex || 0]})`}><Sparkles size={16} /></button>
                    </>}
                    <button className={modal.wireframe ? 'active' : ''} aria-pressed={Boolean(modal.wireframe)} onClick={() => setModal({ ...modal, wireframe: !modal.wireframe })} title="Переключить сетку Wireframe"><Box size={16} /></button>
                    <button onClick={() => viewerShellRef.current?.requestFullscreen?.().catch(() => setToast('Полноэкранный режим недоступен.'))} title="На весь экран">⛶</button>
                  </div>
                </div>
                : <img src={getProjectCover(modal.project)} alt="" onError={handleImageError} />}
              {modal.project.preview_model_path && !viewerReady && <span className="viewer-loading">Загружаем 3D-просмотр…</span>}
              <span className={`price-tag ${modal.project.price ? 'paid' : ''}`}>{formatPrice(modal.project.price)}</span>
            </div>
            <div className="detail-body">
              <div className="eyebrow">{modal.project.industry}<span>·</span>{modal.project.model_format || modal.project.platform}<span>·</span>{modal.project.project_type}</div>
              <h2>{modal.project.title}</h2><p className="detail-author">Автор <b>{modal.project.author_name}</b> · {new Date(modal.project.created_at).toLocaleDateString('ru-RU')} · {modal.latestVersion ? `Версия ${modal.latestVersion.version_number}` : 'Версия не загружена'}</p>
              <p className="detail-description">{modal.project.description}</p>
              <div className="license-line"><ShieldCheck size={15} /><span>Возрастной рейтинг</span><b>{modal.project.age_rating || '0+'}</b></div>
              {modal.project.demo_url && <a className="button button-outline-dark" href={modal.project.demo_url} target="_blank" rel="noreferrer">Открыть демо-проект <ArrowUpRight size={16} /></a>}
              {modal.license?.attribution_required && <div className="attribution-line"><b>Атрибуция / источник:</b> {modal.project.attribution || modal.project.author_name}</div>}
              {modal.project.gallery?.length > 0 && <div className="detail-gallery">{modal.project.gallery.map((image) => <img src={image} alt="" key={image} onError={handleImageError} />)}</div>}
              <div className="requirements-box">
                <h3>Технический паспорт</h3>
                <div><span>Формат поставки</span><b>{modal.project.model_format || 'Не указан'}</b></div>
                <div><span>Вершины / полигоны</span><b>{glbMetrics
                  ? `${new Intl.NumberFormat('ru-RU').format(glbMetrics.vertices)} / ${new Intl.NumberFormat('ru-RU').format(glbMetrics.polygons)} · по GLB`
                  : `${modal.project.vertex_count ?? '—'} / ${modal.project.polygon_count ?? '—'}`}</b></div>
                <div><span>Текстуры / материалы</span><b>{modal.project.texture_count ?? '—'} / {modal.project.has_pbr ? 'PBR' : 'PBR не подтверждён'}</b></div>
                <div><span>UV / анимация / rig</span><b>{[modal.project.has_uv && 'UV', modal.project.has_animation && 'Анимация', modal.project.has_rig && 'Rig'].filter(Boolean).join(' · ') || 'Не указано'}</b></div>
                <div><span>Готовность к VR</span><b>{modal.project.is_vr_optimized ? 'Заявлена автором' : 'Не заявлена'}</b></div>
                {Object.keys(modal.project.compatibility || {}).length > 0 && <div><span>Совместимость</span><b>{Object.entries(modal.project.compatibility).map(([name, value]) => `${name}: ${value === 'verified' ? 'проверена' : 'заявлена, не проверена'}`).join(' · ')}</b></div>}
                {modal.project.contents?.length > 0 && <div><span>Комплект поставки</span><b>{modal.project.contents.join(', ')}</b></div>}
                {Object.entries(modal.project.requirements || {}).map(([key, value]) => <div key={key}><span>{key}</span><b>{value}</b></div>)}
              </div>
              {modal.project.tags?.length > 0 && <div className="tag-list">{modal.project.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
              <div className="license-box">
                <div className="license-line"><ShieldCheck size={16} /><span>Лицензия</span><b>{modal.license?.name || modal.project.license}</b></div>
                <p>{modal.license?.summary || 'Условия лицензии уточняются.'}</p>
                {modal.license?.attribution_required && <p className="license-warning">Требуется указать автора: {modal.project.author_name}.</p>}
                {!modal.license?.commercial_use && <p className="license-warning">Лицензия не разрешает коммерческое использование.</p>}
                <details><summary>Полный текст лицензии · редакция {modal.license?.version_number || '—'}</summary><p>{modal.license?.body || 'Текст лицензии не загружен.'}</p></details>
              </div>
              {!modal.license?.attribution_required && modal.project.attribution && <div className="attribution-line"><b>Источник:</b> {modal.project.attribution}</div>}
              {modal.project.ai_disclosure && <div className="author-hint">Материалы с применением генеративного ИИ: {modal.project.ai_disclosure}</div>}
              <label className="license-accept"><input type="checkbox" checked={Boolean(modal.acceptLicense)} onChange={(event) => setModal({ ...modal, acceptLicense: event.target.checked })} /><span>Я ознакомился с лицензией и принимаю условия этой редакции для указанной версии модели.</span></label>
              <div className="detail-actions">{Number(modal.project.price) > 0 && !modal.purchased
                ? <button className="button button-lime" disabled={purchaseBusy} onClick={() => handlePurchase(modal.project)}><ShoppingBag size={17} /> {purchaseBusy ? 'Оформляем тестовую покупку…' : `Тестово купить за ${formatPrice(modal.project.price)}`}</button>
                : <button className="button button-lime" onClick={() => handleDownload(modal.project)}><ArrowDownToLine size={17} /> {modal.project.price ? 'Скачать купленное' : 'Получить бесплатно'}</button>}
                {modal.project.video_url && <a className="button button-outline-dark" href={modal.project.video_url} target="_blank" rel="noreferrer">Смотреть видео <ArrowUpRight size={15} /></a>}</div>
              {Number(modal.project.price) > 0 && !modal.purchased && <p className="author-hint">Тестовая покупка для проверки каталога. Реальной оплаты и списания денег нет.</p>}
              <button className="text-button complaint-link" onClick={() => setModal({ type: 'complaint', project: modal.project })}><Flag size={14} /> Сообщить о нарушении прав</button>
              <form className="review-form" onSubmit={(event) => submitReview(event, modal.project.id)}><h3>Оцените проект</h3><div className="review-row"><select name="rating" defaultValue="5"><option value="5">★★★★★ — Отлично</option><option value="4">★★★★ — Хорошо</option><option value="3">★★★ — Нормально</option><option value="2">★★ — Ниже ожиданий</option><option value="1">★ — Плохо</option></select><input name="body" placeholder="Поделитесь впечатлением" maxLength="1500" /><button className="button button-dark">Отправить</button></div></form>
              {modal.reviews?.length > 0 && <div className="review-list"><h3>Отзывы покупателей</h3>{modal.reviews.map((review, index) => <div key={`${review.name}-${index}`}><b>{review.name}</b><span>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span><p>{review.body || 'Оценка без комментария'}</p></div>)}</div>}
              {modal.related?.length > 0 && <div className="related-projects"><h3>Похожие проекты</h3>{modal.related.map((project) => <button key={project.id} onClick={() => showProject(project)}>{project.title}<ArrowUpRight size={14} /></button>)}</div>}
            </div>
          </div>}

          {modal.type === 'account' && <div className="account-content">
            <div className="modal-kicker">ЛИЧНЫЙ КАБИНЕТ</div><div className="account-heading"><div><h2>Привет, {modal.data.user.name}</h2><p>{modal.data.user.email} · {modal.data.user.role}</p></div><button className="text-button" onClick={signOut}>Выйти</button></div>
            <div className="account-tabs" role="tablist">
              <button className={accountTab === 'library' ? 'active' : ''} onClick={() => setAccountTab('library')}><ArrowDownToLine size={16} /> Моя библиотека · {modal.data.library.length}</button>
              <button className={accountTab === 'models' ? 'active' : ''} onClick={() => setAccountTab('models')}><Box size={16} /> Мои модели · {modal.data.projects.length}</button>
              {['moderator', 'admin'].includes(modal.data.user.role) && <button className={accountTab === 'moderation' ? 'active' : ''} onClick={() => setAccountTab('moderation')}><ShieldCheck size={16} /> Модерация и сводка</button>}
            </div>
            {['author', 'admin', 'moderator'].includes(modal.data.user.role) && accountTab === 'models' && <button className="button button-lime account-new" onClick={() => setModal({ type: 'new-project' })}>Добавить 3D-модель <ArrowRight size={16} /></button>}
            {accountTab === 'library' && modal.data.user.role === 'user' && <div className="author-application-card">
              <FileCheck2 size={20} /><div><b>Хотите публиковать модели?</b><p>{modal.data.authorApplication ? `Заявка: ${modal.data.authorApplication.status}${modal.data.authorApplication.reviewer_comment ? ` · ${modal.data.authorApplication.reviewer_comment}` : ''}` : 'Заполните заявку автора. Загружать модели можно после одобрения.'}</p></div>
              {!modal.data.authorApplication || ['rejected', 'more_info'].includes(modal.data.authorApplication.status)
                ? <button className="button button-outline-dark" onClick={() => setModal({ type: 'author-application' })}>Подать заявку</button> : null}
            </div>}
            {accountTab === 'library' && modal.data.library.length > 0 && <div className="account-list"><h3>Моя библиотека и лицензии</h3>{modal.data.library.map((item) => <div className="account-item library-item" key={item.entitlement_id}>
              <span><b>{item.title}</b><small>Версия {item.version_number} · {item.license_name} v{item.license_version} · {new Date(item.accepted_at).toLocaleDateString('ru-RU')}</small>{item.attribution && <small>Атрибуция: {item.attribution}</small>}</span>
              <span className="library-actions"><details><summary>Условия и хеш</summary><p>{item.license_body}</p><small>SHA-256 лицензии: {item.license_sha256}</small></details><button className="text-button" onClick={() => downloadLicense(item.license_acceptance_id)}>Подтверждение</button><button className="text-button" onClick={() => handleDownload(item, item.model_version_id)}>Скачать</button></span>
            </div>)}</div>}
            {accountTab === 'models' && modal.data.projects.length > 0 && <div className="account-list"><h3>Мои модели</h3>{modal.data.projects.map((project) => <div className="account-item project-account-item" key={project.id}>
            <span><b>{project.title}</b><small>{project.status} · {project.downloads_count} скачиваний · {project.views_count} {russianPlural(project.views_count, 'просмотр', 'просмотра', 'просмотров')}{project.reviewer_comment ? ` · замечания: ${project.reviewer_comment}` : ''}</small>
                <img className="account-cover-preview" src={getProjectCover(project)} alt={`Обложка «${project.title}»`} onError={handleImageError} />
                <div className="author-upload-actions">
                  <label className="upload-button">Обложка<input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={(event) => uploadCover(event, project.id)} /></label>
                  <label className="upload-button">Файл модели<input type="file" accept=".zip,.7z,.rar,.glb,.gltf,.fbx,.obj,.blend,.stl,.usd,.usdz,.m3d,.a3d,.step,.iges" onChange={(event) => uploadFile(event, project.id)} /></label>
                  <label className="upload-button">GLB-превью<input type="file" accept=".glb,model/gltf-binary" onChange={(event) => uploadPreview(event, project.id)} /></label>
                  {project.status === 'revisions' && <button className="text-button" onClick={() => resubmitProject(project.id)}>Отправить исправления</button>}
                </div>
                {project.latest_version_id && ['pending', 'revisions'].includes(project.status) && <AlternativeFormatUpload project={project} onSubmit={uploadAlternativeFormat} />}
              </span>
            </div>)}</div>}
            {accountTab === 'moderation' && modal.queue?.length > 0 && <div className="account-list"><h3>Проверка моделей <span className="count-pill">{modal.queue.length}</span></h3>{modal.queue.map((project) => <div className="account-item" key={project.id}>
              <span><b>{project.title}</b><small>{project.author_name} · {project.industry} · {project.model_format} · {project.preview_model_path ? 'есть GLB-превью' : 'нет 3D-превью'}</small><small>{project.rights_confirmed ? 'Права подтверждены автором' : 'Нет подтверждения прав'}</small></span>
              <div className="moderation-actions"><button title="Опубликовать" onClick={() => moderate(project.id, 'published')}><Check size={17} /></button><button title="Запросить исправления" onClick={() => moderate(project.id, 'revisions')}><FileCheck2 size={16} /></button><button title="В архив" onClick={() => moderate(project.id, 'archived')}><X size={17} /></button></div>
            </div>)}</div>}
            {accountTab === 'moderation' && modal.applications?.length > 0 && <div className="account-list"><h3>Заявки авторов <span className="count-pill">{modal.applications.length}</span></h3><AuthorApplications applications={modal.applications} onReview={reviewAuthorApplication} /></div>}
            {accountTab === 'moderation' && modal.complaints?.length > 0 && <div className="account-list"><h3>Жалобы <span className="count-pill">{modal.complaints.length}</span></h3>{modal.complaints.map((complaint) => <div className="account-item" key={complaint.id}>
              <span><b>{complaint.title} · {complaint.reason}</b><small>{complaint.reporter_name || complaint.email} · {complaint.details}</small></span>
              <div className="moderation-actions"><button title="Начать проверку" onClick={() => reviewComplaint(complaint.id, 'reviewing', false)}><Search size={16} /></button><button title="Скрыть модель и решить" onClick={() => reviewComplaint(complaint.id, 'resolved', true)}><ShieldCheck size={16} /></button><button title="Отклонить жалобу" onClick={() => reviewComplaint(complaint.id, 'rejected', false)}><X size={17} /></button></div>
            </div>)}</div>}
            {accountTab === 'moderation' && modal.report && <div className="account-list"><h3>Операционная сводка</h3><div className="report-grid">{Object.entries({
              'Модели опубликованы': modal.report.models_published,
              'Ожидают проверки': modal.report.models_pending,
              'Заявки авторов': modal.report.author_applications,
              'Скачивания': modal.report.downloads,
              'Тестовые покупки': modal.report.demo_purchases,
              'Сумма тестовых покупок': formatPrice(modal.report.demo_purchase_volume),
              'Жалобы': modal.report.complaints,
              'Файлы, МБ': (Number(modal.report.stored_bytes) / 1024 / 1024).toFixed(1),
            }).map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div></div>}
            {accountTab === 'moderation' && modal.data.user.role === 'admin' && <AdminUsers users={modal.users || []} onRoleChanged={async () => {
            const refreshed = await api('/api/admin/users')
            setModal({ ...modal, users: refreshed.users })
            }} />}
            {accountTab === 'library' && modal.data.purchases.length > 0 && <div className="account-list"><h3>История покупок</h3>{modal.data.purchases.map((item) => <div className="account-item" key={item.id}><span><b>{item.title}</b><small>Тестовая покупка · {new Date(item.created_at).toLocaleDateString('ru-RU')}</small></span><strong>{formatPrice(item.amount)}</strong></div>)}</div>}
            {accountTab === 'library' && !modal.data.library.length && !modal.data.purchases.length && <div className="empty-account">Здесь появятся ваши лицензии и покупки.</div>}
            {accountTab === 'models' && !modal.data.projects.length && <div className="empty-account">Вы пока не добавили модели.</div>}
          </div>}

          {modal.type === 'author-application' && <div className="new-project-content">
            <div className="modal-kicker">ДОПУСК АВТОРА</div><h2>Заявка на публикацию</h2><p>Команда VR Concept рассмотрит портфолио и описание вашего опыта. Публиковать модели можно только после одобрения заявки.</p>
            <form className="form-stack" onSubmit={submitAuthorApplication}>
              <label>Ссылка на портфолио<input name="portfolioUrl" type="url" placeholder="https://..." /></label>
              <label>Опыт и планируемые материалы<textarea name="message" rows="5" required minLength="20" maxLength="3000" placeholder="Расскажите о своих 3D-моделях, правах на материалы и форматах..." /></label>
              <button className="button button-dark full-button">Отправить заявку <ArrowRight size={17} /></button>
            </form>
          </div>}

          {modal.type === 'complaint' && <div className="new-project-content">
            <div className="modal-kicker">ЗАЩИТА ПРАВ</div><h2>Сообщить о нарушении</h2><p>Жалоба на модель «{modal.project.title}» будет передана модераторам и зарегистрирована для проверки.</p>
            <form className="form-stack" onSubmit={(event) => submitComplaint(event, modal.project.id)}>
              <label>Основание<select name="reason" required><option>Нарушение авторских прав</option><option>Нарушение лицензии</option><option>Вредоносный или некорректный файл</option><option>Вводящее в заблуждение описание</option><option>Другое</option></select></label>
              <label>Подробности<textarea name="details" rows="5" required minLength="20" maxLength="3000" /></label>
              <button className="button button-dark full-button">Отправить жалобу <Flag size={16} /></button>
            </form>
          </div>}

          {modal.type === 'new-project' && <div className="new-project-content">
            <div className="modal-kicker">АВТОРСКИЙ КАБИНЕТ</div><h2>Новый VR-проект</h2><p>Карточка появится после заполнения паспорта, ссылок на демо и исходные файлы, загрузки GLB-превью, подтверждения прав и решения модератора.</p>
            <form className="form-stack project-form" onSubmit={submitProject}>
              <label>Название · до 150 символов<input name="title" required maxLength="150" /></label><label>Краткое описание · до 300 символов<input name="summary" required maxLength="300" /></label>
              <label>Описание · до 5000 символов<textarea name="description" rows="4" required maxLength="5000" /></label>
              <div className="form-grid"><label>Категория<select name="industry" required>{industryOptions.map((item) => <option key={item}>{item}</option>)}</select></label><label>Назначение<select name="projectType" required>{typeOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div>
              <div className="form-grid"><label>Формат основного файла<select name="modelFormat" required>{formatOptions.map((item) => <option key={item}>{item}</option>)}</select></label><label>Цена, ₽ · до 100 000 000<input name="price" type="number" min="0" max="100000000" defaultValue="0" required /></label></div>
              <label>Лицензия<select name="licenseSlug" required>{licenses.map((license) => <option value={license.slug} key={license.slug}>{license.name} — {license.summary}</option>)}</select></label>
              <div className="form-grid"><label>Теги через запятую · до 1000 символов<input name="tags" maxLength="1000" placeholder="low-poly, sci-fi, VR" /></label><label>Платформа<select name="platform" required>{platformOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div>
              <div className="form-grid"><label>Ссылка на демо-проект<input name="demoUrl" type="url" maxLength="2000" placeholder="https://demo.vrconcept.ru/project" /></label><label>Возрастной рейтинг<select name="ageRating" required><option>0+</option><option>6+</option><option>12+</option><option>16+</option><option>18+</option></select></label></div>
              <CoverPicker name="coverFile" required />
              <label>Файл модели · до 2 ГБ<input name="modelFile" type="file" accept=".zip,.7z,.rar,.glb,.gltf,.fbx,.obj,.blend,.stl,.usd,.usdz,.m3d,.a3d,.step,.iges" required /></label>
              <label>3D-превью GLB · до 100 МБ<input name="previewFile" type="file" accept=".glb,model/gltf-binary" required /></label>
              <details className="optional-model-details"><summary>Дополнительные характеристики (необязательно)</summary>
              <div className="form-grid"><label>Вершины<input name="vertexCount" type="number" min="0" /></label><label>Полигоны<input name="polygonCount" type="number" min="0" /></label></div>
              <label>Количество текстур<input name="textureCount" type="number" min="0" /></label>
              <div className="form-check-grid">
                <label><input name="hasPbr" type="checkbox" /> PBR-материалы</label><label><input name="hasUv" type="checkbox" /> UV-развёртка</label>
                <label><input name="hasAnimation" type="checkbox" /> Анимация</label><label><input name="hasRig" type="checkbox" /> Скелет / rig</label>
                <label><input name="isVrOptimized" type="checkbox" /> Оптимизирована для VR (заявление автора)</label>
                <label><input name="compatibleBlender" type="checkbox" /> Blender (заявлено автором)</label>
                <label><input name="compatibleUnity" type="checkbox" /> Unity (заявлено автором)</label>
                <label><input name="compatibleVrConcept" type="checkbox" /> VR Concept (заявлено автором)</label>
                <label><input name="compatibleAstra" type="checkbox" /> Astra Linux</label>
                <label><input name="compatibleAlt" type="checkbox" /> Alt Linux</label>
                <label><input name="compatibleRedOs" type="checkbox" /> РЕД ОС</label>
                <label><input name="modeVr" type="checkbox" /> Режим VR-шлема</label>
                <label><input name="modeFps" type="checkbox" /> FPS-режим (без VR)</label>
                <label><input name="modeNettleDesk" type="checkbox" /> NettleDesk</label>
              </div>
              <label>Состав поставки · до 1000 символов<input name="contents" maxLength="1000" placeholder="модель, текстуры, инструкция, LICENSE.txt" /></label>
              <label>Сторонние / созданные ИИ компоненты · до 1000 символов<textarea name="aiDisclosure" rows="2" maxLength="1000" /></label>
              </details>
              <label>Атрибуция / первоисточник · обязательно для соответствующих лицензий<input name="attribution" maxLength="1000" placeholder="Имя автора, ссылка на источник и требуемая формулировка" /></label>
              <label className="rights-confirm"><input name="allowDonation" type="checkbox" /> Разрешить добровольное пожертвование автору для бесплатного проекта</label>
              <label className="rights-confirm"><input name="rightsConfirmed" type="checkbox" required /> Подтверждаю, что имею законные права на модель, текстуры и все сторонние компоненты.</label>
              <p className="upload-policy">Картинка и модель прикрепятся к карточке автоматически. GLB-превью отображается публично — не загружайте в него коммерческие исходники.</p>
              <button className="button button-dark full-button">Создать черновик на проверку <ArrowRight size={17} /></button>
            </form>
          </div>}

          {modal.type === 'download' && <DownloadDialog modal={modal} setModal={setModal} onSubmit={submitDownload} />}

          {modal.type === 'page' && <PageModal slug={modal.slug} />}
        </div>
      </div>}
      {modal?.type === 'auth' && authLegalPage && <div className="modal-backdrop auth-legal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setAuthLegalPage(null)}>
        <div className="modal-panel" role="dialog" aria-modal="true">
          <button className="modal-close" onClick={() => setAuthLegalPage(null)} aria-label="Вернуться к регистрации"><X size={20} /></button>
          <PageModal slug={authLegalPage} />
        </div>
      </div>}
      {!cookieConsent && <aside className="cookie-notice" aria-label="Сведения о cookies">
        <div><b>Необходимые cookies</b><p>Для авторизации используется сессионная cookie: она недоступна JavaScript и отправляется только в рамках сайта. Аналитические и рекламные cookies не используются.</p></div>
        <button className="button button-lime" onClick={() => saveCookieConsent('accepted')}>Понятно</button>
      </aside>}
      {toast && <div className="toast"><span className="toast-mark"><Check size={15} /></span>{toast}</div>}
    </div>
  )
}

export default App
