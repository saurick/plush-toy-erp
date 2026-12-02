import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftOutlined, ArrowRightOutlined, CloseOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { DEV_WORKBENCH_JOURNEYS } from '../config/devWorkbenchJourneys.mjs'
import { restoreDevReadingPosition } from './DevReadingNavigation.jsx'

const JourneyContext = createContext(null)
const journeyStorageKey = 'plush.dev-workbench.journey'

function readJourney() {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(journeyStorageKey) || 'null')
    const definition = DEV_WORKBENCH_JOURNEYS.find(({ key }) => key === saved?.key)
    const validFrame = (frame) => /^\/__dev(?:\/|$)/u.test(frame?.pathname)
    if (!definition?.steps[saved.index] || !validFrame(saved.origin)) return null
    return { definition, index: saved.index, origin: saved.origin, frames: saved.frames.map((frame) => validFrame(frame) ? frame : undefined) }
  } catch {
    return null
  }
}

function persistJourney(journey) {
  try {
    if (!journey) {
      window.sessionStorage.removeItem(journeyStorageKey)
      return
    }
    const saveFrame = (frame) => {
      if (!frame) return null
      const { pathname, search, hash, scroll, focus } = frame
      return { pathname, search, hash, scroll, focus }
    }
    window.sessionStorage.setItem(journeyStorageKey, JSON.stringify({
      key: journey.definition.key,
      index: journey.index,
      origin: saveFrame(journey.origin),
      frames: journey.frames.map(saveFrame),
    }))
  } catch {
    // Journey navigation also works when tab storage is unavailable.
  }
}

function stepDestination(step, location) {
  if (!step.customerScoped) return step.to
  const previous = new URLSearchParams(location.search)
  const next = new URLSearchParams(step.to.search)
  for (const key of ['customer', 'release']) {
    if (previous.has(key)) next.set(key, previous.get(key))
  }
  return { ...step.to, search: next.toString() }
}

export function DevWorkbenchJourneyProvider({ children }) {
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const [journey, setJourney] = useState(readJourney)
  const [restoring, setRestoring] = useState(null)
  const nextFrame = useRef(0)
  const adapters = useRef(new Map())
  const resetScroll = useRef(false)
  const observedLocationKey = useRef(null)
  const capture = useCallback((focusElement) => ({
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
    state: location.state,
    scroll: window.scrollY,
    focus: focusElement
      ? (focusElement.getAttribute('aria-label') || focusElement.textContent).trim()
      : '',
    snapshots: Object.fromEntries(
      [...adapters.current].map(([scope, snapshot]) => [scope, snapshot()])
    ),
  }), [location])
  const updateJourney = useCallback((next) => {
    setJourney(next)
    persistJourney(next)
  }, [])
  const openFrame = useCallback((frame, step) => {
    const { pathname, search, hash } = frame
    const id = ++nextFrame.current
    setRestoring({ ...frame, id })
    navigate({ pathname, search, hash }, {
      state: { ...frame.state, workbenchJourneyFrame: id, workbenchJourneyStep: step },
      preventScrollReset: true,
    })
  }, [navigate])
  const openStep = useCallback((step, marker) => {
    resetScroll.current = true
    setRestoring(null)
    navigate(stepDestination(step, location), { state: { workbenchJourneyStep: marker } })
  }, [location, navigate])
  const start = useCallback((definition, focusElement) => {
    const origin = capture(focusElement)
    updateJourney({ definition, index: 0, origin, frames: [] })
    openStep(definition.steps[0], { key: definition.key, index: 0 })
  }, [capture, openStep, updateJourney])
  const selectStep = useCallback((index) => {
    if (index === journey.index) return
    const step = journey.definition.steps[index]
    if (!step) return
    const frames = [...journey.frames]
    frames[journey.index] = capture()
    updateJourney({ ...journey, index, frames })
    const marker = { key: journey.definition.key, index }
    if (frames[index]) openFrame(frames[index], marker)
    else openStep(step, marker)
  }, [capture, journey, openFrame, openStep, updateJourney])
  const returnToStart = useCallback(() => {
    openFrame(journey.origin)
    updateJourney(null)
  }, [journey, openFrame, updateJourney])
  const close = useCallback(() => updateJourney(null), [updateJourney])
  useLayoutEffect(() => {
    if (observedLocationKey.current === location.key) return
    observedLocationKey.current = location.key
    const marker = location.state?.workbenchJourneyStep
    if (navigationType === 'POP' && journey && marker?.key === journey.definition.key && journey.definition.steps[marker.index] && marker.index !== journey.index) {
      updateJourney({ ...journey, index: marker.index })
    }
  }, [journey, location.key, location.state, navigationType, updateJourney])
  useLayoutEffect(() => {
    if (!resetScroll.current) return
    resetScroll.current = false
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.key])

  const restoreId = location.state?.workbenchJourneyFrame
  useLayoutEffect(() => {
    if (!restoring || restoring.id !== restoreId) return undefined
    let expected = true
    const inputs = ['wheel', 'pointerdown', 'keydown']
    const clock = window.setTimeout(stop, 3000)
    let frame = 0
    function stop() {
      expected = false
      window.cancelAnimationFrame(frame)
      window.clearTimeout(clock)
      inputs.forEach((event) => window.removeEventListener(event, stop, true))
    }
    function restore() {
      if (!expected) return
      const top = (document.scrollingElement?.scrollHeight || 0) - window.innerHeight
      if ((top >= restoring.scroll || restoring.focus) && restoreDevReadingPosition(restoring)) stop()
      else frame = window.requestAnimationFrame(restore)
    }
    inputs.forEach((event) => window.addEventListener(event, stop, true))
    frame = window.requestAnimationFrame(restore)
    return stop
  }, [restoring, restoreId])

  const value = useMemo(() => ({
    adapters,
journey,
start,
selectStep,
returnToStart,
restoring,
close,
    locationState: location.state,
    restoreId,
  }), [journey, start, selectStep, returnToStart, restoring, close, location.state, restoreId])
  return (
    <JourneyContext.Provider value={value}>
      {children}
    </JourneyContext.Provider>
  )
}

export function useDevWorkbenchJourneySnapshot(scope, capture, restore) {
  const context = useContext(JourneyContext)
  const functions = useRef({ capture, restore })
  functions.current = { capture, restore }
  const lastRestored = useRef(null)
  const adapters = context?.adapters
  const frame = context?.restoring
  const restoreId = context?.restoreId
  useLayoutEffect(() => {
    if (!adapters) return undefined
    const snapshots = adapters.current
    const read = () => functions.current.capture()
    snapshots.set(scope, read)
    return () => {
      if (snapshots.get(scope) === read) snapshots.delete(scope)
    }
  }, [adapters, scope])
  useLayoutEffect(() => {
    if (!frame || frame.id !== restoreId || lastRestored.current === frame.id) return
    if (!frame.snapshots || !Object.hasOwn(frame.snapshots, scope)) return
    lastRestored.current = frame.id
    functions.current.restore(frame.snapshots[scope])
  }, [frame, scope, restoreId])
}

export function DevWorkbenchJourneyCards() {
  const { start } = useContext(JourneyContext)
  return (
    <section className="erp-dev-journey-start" aria-labelledby="dev-workbench-journey-title">
      <h2 id="dev-workbench-journey-title">从当前任务开始</h2>
      <div className="erp-dev-journey-start__grid">
        {DEV_WORKBENCH_JOURNEYS.map((definition) => (
          <article key={definition.key} className="erp-dev-journey-card">
            <h3>{definition.label}</h3>
            <p>{definition.description}</p>
            <ol aria-label="任务步骤">
              {definition.steps.map(({ label }) => <li key={label}>{label}</li>)}
            </ol>
            <Button type="primary" size="small" aria-label={`开始${definition.label}`} onClick={(event) => start(definition, event.currentTarget)}>
              开始这项任务
            </Button>
          </article>
        ))}
      </div>
    </section>
  )
}

export function DevWorkbenchJourneyBar() {
  const { journey, selectStep, returnToStart, close, locationState } = useContext(JourneyContext) || {}
  if (!journey) return null
  const { definition, index } = journey
  const step = definition.steps[index]
  const hasNext = index + 1 < definition.steps.length
  return (
    <section className="erp-dev-journey-bar" aria-label="当前任务">
      <div className="erp-dev-journey-bar__context">
        <strong>{definition.label}</strong>
        <ol aria-label="任务步骤">
          {definition.steps.map(({ label }, stepIndex) => (
            <li key={label} aria-current={index === stepIndex ? 'step' : undefined}>
              {index === stepIndex ? <span>{label}</span> : (
                <Button type="text" size="small" onClick={() => selectStep(stepIndex)}>{label}</Button>
              )}
            </li>
          ))}
        </ol>
      </div>
      <div className="erp-dev-journey-bar__actions">
        {step.detail ? <Link to={step.detail.to} state={locationState}>{step.detail.label}</Link> : null}
        <Button size="small" icon={<ArrowLeftOutlined aria-hidden="true" />} disabled={index === 0} onClick={() => selectStep(index - 1)}>上一处</Button>
        {hasNext ? (
          <Button size="small" type="primary" icon={<ArrowRightOutlined aria-hidden="true" />} iconPosition="end" onClick={() => selectStep(index + 1)}>下一处</Button>
        ) : null}
        <Button size="small" onClick={returnToStart}>回到起点</Button>
        <Button size="small" type="text" icon={<CloseOutlined />} aria-label="关闭任务指引" onClick={close} />
      </div>
    </section>
  )
}
