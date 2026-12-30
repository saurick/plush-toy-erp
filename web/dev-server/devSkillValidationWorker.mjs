import { parentPort, workerData } from 'node:worker_threads'
import { validateSkillRoot } from '../../scripts/qa/skill-health.mjs'

parentPort.postMessage(validateSkillRoot(workerData))
