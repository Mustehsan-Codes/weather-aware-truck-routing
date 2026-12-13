export function ConfigErrorScreen({ message }: { message: string }) {
  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <div role="alert" className="max-w-lg rounded-lg border border-red-200 bg-white p-6 shadow">
        <h1 className="text-lg font-semibold text-red-800">Deployment not configured</h1>
        <p className="mt-2 text-sm text-slate-700">{message}</p>
        <p className="mt-2 text-sm text-slate-600">
          Set <code className="rounded bg-slate-100 px-1">VITE_API_BASE_URL</code> to the API’s public https
          URL and rebuild the site. No requests have been sent.
        </p>
      </div>
    </main>
  )
}
