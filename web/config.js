// Which city the map opens with: a folder name in web/cities/ (each city you build gets one).
// You can also open any built city with ?city=<folder> on the address, e.g. http://localhost:8080/?city=auckland
window.MM_CITY = new URLSearchParams(location.search).get('city') || 'auckland';
