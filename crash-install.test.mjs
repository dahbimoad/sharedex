import test from 'node:test'
import {crashes} from './crashes.mjs'

test('interrupted install resumes safely',t=>crashes(t,'install'))
