import { simpleCommand, limitedText, useServices } from '../_simple.js'
const CODES = new Map([[0, 'Clear sky'], [1, 'Mostly clear'], [2, 'Partly cloudy'], [3, 'Overcast'], [45, 'Fog'], [48, 'Freezing fog'],
  [51, 'Light drizzle'], [53, 'Drizzle'], [55, 'Heavy drizzle'], [61, 'Light rain'], [63, 'Rain'], [65, 'Heavy rain'],
  [71, 'Light snow'], [73, 'Snow'], [75, 'Heavy snow'], [80, 'Rain showers'], [81, 'Heavy rain showers'], [82, 'Violent rain showers'],
  [95, 'Thunderstorm'], [96, 'Thunderstorm with hail'], [99, 'Severe thunderstorm with hail']])
export default simpleCommand({
  name: 'weather', category: 'info',
  description: 'Show the current weather for a city.',
  usage: 'weather <city>', example: '!weather Abuja',
  async execute(text, context) {
    const city = limitedText(text, 60)
    const services = useServices(context)
    const geo = await services.fetchJson('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(city))
    const place = geo?.results?.[0]
    if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return 'No place named “' + city + '” was found.'
    const data = await services.fetchJson('https://api.open-meteo.com/v1/forecast?current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&latitude=' +
      encodeURIComponent(place.latitude) + '&longitude=' + encodeURIComponent(place.longitude))
    const now = data?.current
    if (!now || !Number.isFinite(now.temperature_2m)) return 'The weather service has no current data for ' + place.name + '.'
    const where = [place.name, place.admin1, place.country].filter(Boolean).join(', ').slice(0, 120)
    return where + '\n' + (CODES.get(now.weather_code) || 'Conditions unavailable') + ', ' + now.temperature_2m + '°C (feels like ' + now.apparent_temperature + '°C)\n' +
      'Humidity ' + now.relative_humidity_2m + '% · Wind ' + now.wind_speed_10m + ' km/h'
  },
})
