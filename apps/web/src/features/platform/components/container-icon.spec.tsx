import {
  IconBox,
  IconBrandMysql,
  IconBrandNextcloud,
  IconBrandNginx,
  IconDatabase,
  IconHome
} from '@tabler/icons-react'
import { expect, it } from 'vitest'
import { imageGlyph } from './container-icon'

it.each([
  ['nginx', IconBrandNginx],
  ['jc21/nginx-proxy-manager:latest', IconBrandNginx],
  ['mariadb:11@sha256:0f1e', IconBrandMysql],
  ['registry.lan:5000/team/postgres:17', IconDatabase],
  ['ghcr.io/home-assistant/home-assistant:stable', IconHome],
  // What it is comes before who made it.
  ['ghcr.io/nextcloud-releases/aio-postgresql:latest', IconDatabase],
  ['ghcr.io/nextcloud-releases/aio-imaginary:latest', IconBrandNextcloud],
  // A registry is no software.
  ['docker.io/acme/shop:1', IconBox],
  ['registry.lan:5000/shop', IconBox],
  ['sha256:cc93ec49a64c', IconBox]
])('knows the software in %s', (reference, glyph) => {
  expect(imageGlyph(reference)).toBe(glyph)
})
