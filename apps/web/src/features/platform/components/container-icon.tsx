import { createElement } from 'react'
import {
  IconAntenna,
  IconBox,
  IconBrandAndroid,
  IconBrandAnsible,
  IconBrandCloudflare,
  IconBrandDebian,
  IconBrandDocker,
  IconBrandElastic,
  IconBrandFedora,
  IconBrandFirefox,
  IconBrandGit,
  IconBrandGithub,
  IconBrandGitlab,
  IconBrandGolang,
  IconBrandMatrix,
  IconBrandMinecraft,
  IconBrandMongodb,
  IconBrandMysql,
  IconBrandNextcloud,
  IconBrandNginx,
  IconBrandNodejs,
  IconBrandPhp,
  IconBrandPython,
  IconBrandRust,
  IconBrandSentry,
  IconBrandSupabase,
  IconBrandUbuntu,
  IconBrandVscode,
  IconBrandWordpress,
  IconBroadcast,
  IconChartLine,
  IconCloudDownload,
  IconDatabase,
  IconDeviceCctv,
  IconFolders,
  IconHome,
  IconKey,
  IconMountain,
  IconMovie,
  IconMusic,
  IconPhoto,
  IconRoute,
  IconShieldLock,
  IconStack2,
  type Icon,
  IconSparkles
} from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { MachineTile } from '@/shared/ui/machine-icon/machine-tile'

/**
 * What an image is known by: its name or a word of it. Rebroid ships these icons itself, because a logo from a public
 * server would tell that server what runs here.
 */
const glyphs = new Map<string, Icon>([
  ...['redroid', 'android'].map(name => [name, IconBrandAndroid] as const),
  ...['nginx', 'openresty'].map(name => [name, IconBrandNginx] as const),
  ...['traefik', 'caddy', 'haproxy', 'envoy', 'httpd', 'apache'].map(name => [name, IconRoute] as const),
  ...['mysql', 'mariadb'].map(name => [name, IconBrandMysql] as const),
  ...['mongo', 'mongodb'].map(name => [name, IconBrandMongodb] as const),
  ...['postgres', 'postgresql', 'postgis', 'timescaledb', 'clickhouse', 'influxdb', 'couchdb', 'mssql'].map(
    name => [name, IconDatabase] as const
  ),
  ...['redis', 'valkey', 'memcached', 'dragonfly', 'keydb'].map(name => [name, IconStack2] as const),
  ...['elasticsearch', 'kibana', 'opensearch'].map(name => [name, IconBrandElastic] as const),
  ...['mosquitto', 'rabbitmq', 'kafka', 'nats', 'emqx', 'mqtt', 'zigbee2mqtt', 'govee2mqtt'].map(
    name => [name, IconBroadcast] as const
  ),
  ...['grafana', 'prometheus', 'netdata', 'uptime', 'cadvisor', 'loki'].map(name => [name, IconChartLine] as const),
  ...['homeassistant', 'home-assistant', 'esphome', 'nodered', 'openhab'].map(name => [name, IconHome] as const),
  ...['matter', 'unifi'].map(name => [name, IconAntenna] as const),
  ...['frigate', 'zoneminder', 'go2rtc', 'scrypted'].map(name => [name, IconDeviceCctv] as const),
  ...['jellyfin', 'plex', 'pms', 'emby', 'sonarr', 'radarr', 'tautulli', 'jellyseerr'].map(
    name => [name, IconMovie] as const
  ),
  ...['navidrome', 'lidarr', 'audiobookshelf'].map(name => [name, IconMusic] as const),
  ...['immich', 'photoprism'].map(name => [name, IconPhoto] as const),
  ...['qbittorrent', 'transmission', 'sabnzbd', 'deluge'].map(name => [name, IconCloudDownload] as const),
  ...['vaultwarden', 'bitwarden', 'vault', 'keycloak', 'authelia', 'authentik'].map(name => [name, IconKey] as const),
  ...['pihole', 'adguardhome', 'wireguard', 'tailscale', 'gluetun', 'crowdsec'].map(
    name => [name, IconShieldLock] as const
  ),
  ...['minio', 'syncthing', 'samba', 'filebrowser', 'seafile'].map(name => [name, IconFolders] as const),
  ...['docker', 'dind', 'portainer', 'arcane', 'watchtower', 'registry'].map(name => [name, IconBrandDocker] as const),
  ...['gitea', 'forgejo', 'git'].map(name => [name, IconBrandGit] as const),
  ['nextcloud', IconBrandNextcloud],
  ['wordpress', IconBrandWordpress],
  ['gitlab', IconBrandGitlab],
  ['github', IconBrandGithub],
  ['cloudflared', IconBrandCloudflare],
  ['supabase', IconBrandSupabase],
  ['sentry', IconBrandSentry],
  ['minecraft', IconBrandMinecraft],
  ['ansible', IconBrandAnsible],
  ['ollama', IconSparkles],
  ['firefox', IconBrandFirefox],
  ...['synapse', 'element'].map(name => [name, IconBrandMatrix] as const),
  ...['code', 'vscode'].map(name => [name, IconBrandVscode] as const),
  ['node', IconBrandNodejs],
  ['python', IconBrandPython],
  ['golang', IconBrandGolang],
  ['php', IconBrandPhp],
  ['rust', IconBrandRust],
  ['ubuntu', IconBrandUbuntu],
  ['debian', IconBrandDebian],
  ['fedora', IconBrandFedora],
  ['alpine', IconMountain]
])

/** The icon of the software in an image, read from its name: the last part of it first, then who published it. */
export const imageGlyph = (reference: string): Icon => {
  const path = reference
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/:[^/]*$/, '')
    .split('/')
  if (path.length > 1 && /[.:]|^localhost$/.test(path[0])) path.shift()
  for (const part of path.reverse()) {
    for (const word of [part, ...part.split(/[-_.]/)]) {
      const glyph = glyphs.get(word)
      if (glyph) return glyph
    }
  }
  return IconBox
}

/** The tile in front of a container's name, in the colour of the name. */
export const ContainerIcon = ({ name, image, className }: { name: string; image: string; className?: string }) => (
  <MachineTile
    name={name}
    className={cn('size-9', className)}
  >
    {createElement(imageGlyph(image), { className: 'size-5' })}
  </MachineTile>
)
