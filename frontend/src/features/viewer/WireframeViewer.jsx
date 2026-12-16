import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

function disposeObject(root) {
  root.traverse((object) => {
    object.geometry?.dispose()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    materials.filter(Boolean).forEach((material) => {
      Object.values(material).filter((value) => value?.isTexture).forEach((texture) => texture.dispose())
      material.dispose()
    })
  })
}

export default function WireframeViewer({ src }) {
  const containerRef = useRef(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined

    let active = true
    let frameId
    let model
    let renderer
    let controls
    const controller = new AbortController()
    setError('')
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#e9efed')
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 100000)
    camera.position.set(3, 2.4, 3)

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      container.appendChild(renderer.domElement)
      controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.target.set(0, 0, 0)
    } catch (renderError) {
      setError(`Wireframe-просмотр недоступен: ${renderError.message}`)
      return undefined
    }

    const resize = () => {
      const { width, height } = container.getBoundingClientRect()
      if (!width || !height) return
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(container)
    window.addEventListener('resize', resize)
    resize()

    const render = () => {
      if (!active) return
      frameId = requestAnimationFrame(render)
      controls.update()
      renderer.render(scene, camera)
    }
    render()

    fetch(src, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Не удалось загрузить GLB-превью.')
        return response.arrayBuffer()
      })
      .then((buffer) => new Promise((resolve, reject) => {
        new GLTFLoader().parse(buffer, '', resolve, reject)
      }))
      .then((gltf) => {
        if (!active) {
          disposeObject(gltf.scene)
          return
        }
        model = gltf.scene
        model.traverse((object) => {
          if (!object.isMesh) return
          const previous = Array.isArray(object.material) ? object.material : [object.material]
          previous.filter(Boolean).forEach((material) => material.dispose())
          object.material = new THREE.MeshBasicMaterial({ color: '#117d78', wireframe: true })
        })
        model.updateMatrixWorld(true)
        const bounds = new THREE.Box3().setFromObject(model)
        const center = bounds.getCenter(new THREE.Vector3())
        const size = bounds.getSize(new THREE.Vector3())
        const distance = Math.max(size.x, size.y, size.z, 1) * 1.8
        model.position.sub(center)
        scene.add(model)
        camera.position.set(distance, distance * 0.75, distance)
        camera.near = Math.max(distance / 10000, 0.001)
        camera.far = distance * 100
        camera.updateProjectionMatrix()
        controls.target.set(0, 0, 0)
        controls.update()
      })
      .catch((loadError) => {
        if (active) setError(`Не удалось построить каркас GLB: ${loadError.message}`)
      })

    return () => {
      active = false
      controller.abort()
      cancelAnimationFrame(frameId)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      controls.dispose()
      if (model) disposeObject(model)
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [src])

  return <div className="wireframe-viewer" ref={containerRef}>
    {error && <div className="viewer-error">{error}</div>}
  </div>
}
