import test from 'node:test'
import {crashes} from './crashes.mjs'

test('interrupted rollback resumes safely',t=>crashes(t,'rollback'))
