import * as messages from '../messages/en'

export { messages }

/** Renders nothing: `next/dynamic` preloads the chunk of a component, and this one shares its chunk with the messages. */
const CatalogPreload = () => null

export default CatalogPreload
