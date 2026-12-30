import test from 'node:test'
import {crashes} from './crashes.mjs'

test('interrupted update resumes safely',t=>crashes(t,'update'))
