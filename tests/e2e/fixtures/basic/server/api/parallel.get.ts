/** Several backend calls on one event, while its access token is being renewed. */
export default defineEventHandler(async (event) => {
  const responses = await Promise.all([1, 2, 3].map(() => bffFetch(event, '/v1/echo/')))

  return Promise.all(responses.map(response => response.json()))
})
