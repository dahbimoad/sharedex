import test from 'node:test'
import {crashes} from './crashes.mjs'

test('interrupted init resumes safely',t=>crashes(t,'init'))
