import { render } from '@testing-library/react'
import type { ReactElement } from 'react'

import { ApiClientContext } from '../hooks/apiClientContext'
import type { ApiClient } from '../services/apiClient'
import { createReadiness } from '../services/readiness'
import type { Place, PlanTripRequest, TripPlan } from '../types/api'

export function fakeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    readiness: createReadiness({ check: async () => true }),
    planTrip: async (_request: PlanTripRequest): Promise<TripPlan> => {
      throw new Error('planTrip not stubbed')
    },
    searchPlaces: async (_query: string): Promise<Place[]> => [],
    ...overrides,
  }
}

export function renderWithClient(ui: ReactElement, client: ApiClient = fakeClient()) {
  return { client, ...render(<ApiClientContext value={client}>{ui}</ApiClientContext>) }
}
