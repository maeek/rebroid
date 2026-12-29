const dockerHub = 'docker.io'

/**
 * An image reference with its registry and tag, as an engine reads it: `nginx`, `docker.io/nginx` and `nginx:latest`
 * are the same image, so compare references in this form.
 */
export const fullImageReference = (reference: string) => {
  const [first = '', ...rest] = reference.trim().split('/')
  const hasRegistry = rest.length > 0 && (first.includes('.') || first.includes(':') || first === 'localhost')
  const registry = hasRegistry ? first : dockerHub
  const path = hasRegistry ? rest : [first, ...rest]
  if (registry === dockerHub && path.length === 1) path.unshift('library')
  const name = path.join('/')
  return `${registry}/${name}${/[:@]/.test(name) ? '' : ':latest'}`
}
