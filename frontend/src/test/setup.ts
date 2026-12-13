import '@testing-library/jest-dom/vitest'

// jsdom has no canvas/WebGL; report it as unsupported instead of logging "not implemented".
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
