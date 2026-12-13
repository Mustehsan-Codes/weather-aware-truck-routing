import { screen } from '@testing-library/react'

import App from './App'
import { renderWithClient } from './test/renderWithClient'

describe('App', () => {
  it('renders the planner and reports the server as ready', async () => {
    renderWithClient(<App />)
    expect(screen.getByRole('heading', { name: 'RouteWise Weather' })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Plan a trip' })).toBeInTheDocument()
    expect(await screen.findByText('Server ready')).toBeInTheDocument()
  })
})
