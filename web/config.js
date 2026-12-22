// Which city the map opens with: a folder name in web/cities/ (each city you build gets one).
// Normally you pick the city on the setup screen (press H); it's remembered in this browser.
// You can also open any built city with ?city=<folder> on the address, e.g. http://localhost:8080/?city=auckland
// DEFAULT_CITY is used until you pick one.
const DEFAULT_CITY = 'auckland';
window.MM_CITY = new URLSearchParams(location.search).get('city') || localStorage.getItem('mm-city') || DEFAULT_CITY;
