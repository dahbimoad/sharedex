import test from 'node:test'
import {crashes} from './crashes.mjs'

test('interrupted uninstall resumes safely',t=>crashes(t,'uninstall'))
