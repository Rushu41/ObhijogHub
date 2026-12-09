// Background worker for the face finder (see face.js). Receives the model and the screenshot,
// returns face boxes. It has no network access: the extension's security policy applies here too.
import { createFaceModel, findFaces } from './face.js'

self.onmessage = event => {
  const { graph, buffer, bitmap, width, height } = event.data
  try {
    const faces = findFaces(createFaceModel(graph, buffer), bitmap, width, height)
    self.postMessage({ faces })
  } catch (error) {
    self.postMessage({ error: String(error && error.message || error) })
  } finally {
    bitmap.close()
  }
}
