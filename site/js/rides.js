// The sections of the Dolomites Bike Day loop and the rides made from them.
// `at` is a distance along the section in metres (negative counts back from its end) or a [lat, lon].
const town = ['#f4f4ef', '#15181c'], pass = ['#6b3f22', '#f6ead0'], blue = ['#1d4f9a', '#ffffff'];
export const LEGS = {
  campolongo: { from: 'Corvara', to: 'Arabba',
    marks: [{ at: 'top', name: 'Campolongo', ele: 1875 }],
    boards: [
      { at: 130, lines: [['CORVARA', 84], ['Corvara in Badia · 1568 m', 34]], style: town },
      { at: 420, lines: [['Passo Campolongo  6', 46], ['Arabba  10', 46]], style: blue, w: 2.6 },
      { at: 'top', lines: [['PASSO CAMPOLONGO', 46], ['1875 m', 68]], style: pass, w: 2.8 },
      { at: -330, lines: [['ARABBA', 92], ['Fodom · Livinallongo', 34]], style: town }] },
  livinallongo: { from: 'Arabba', to: 'Cernadoi', marks: [],
    boards: [
      { at: 160, lines: [['Passo Falzarego  23', 46], ['Cortina  39', 46]], style: blue, w: 2.6 },
      { at: -200, lines: [['CERNADOI', 84], ['Passo Falzarego  10', 40]], style: blue, w: 2.6 }] },
  falzarego: { from: 'Cernadoi', to: 'Valparola',
    marks: [{ at: [46.519, 12.0083], name: 'Falzarego', ele: 2105 }, { at: -60, name: 'Valparola', ele: 2192 }],
    boards: [
      { at: [46.519, 12.0083], lines: [['PASSO FALZAREGO', 50], ['2105 m', 68]], style: pass, w: 2.8 },
      { at: -60, lines: [['PASSO VALPAROLA', 50], ['2192 m', 68]], style: pass, w: 2.8 }] },
  valparola: { from: 'Valparola', to: 'San Cassiano', marks: [],
    boards: [{ at: -300, lines: [['SAN CASSIANO', 66], ['San Ciascian · Badia', 34]], style: town, w: 2.6 }] },
  labadia: { from: 'San Cassiano', to: 'Corvara', marks: [{ at: [46.583, 11.903], name: 'La Villa' }],
    boards: [
      { at: [46.583, 11.903], lines: [['LA VILLA', 84], ['La Ila · Stern', 34]], style: town },
      { at: -300, lines: [['CORVARA', 84], ['Corvara in Badia · 1568 m', 34]], style: town }] }
};
export const RIDES = [
  { id: 'loop', name: 'Full Bike Day loop', note: 'Campolongo, Falzarego and Valparola', legs: ['campolongo', 'livinallongo', 'falzarego', 'valparola', 'labadia'] },
  { id: 'campolongo', name: 'Passo Campolongo', note: 'Corvara to Arabba', legs: ['campolongo'] },
  { id: 'falzarego', name: 'Falzarego and Valparola', note: 'Arabba to the top of both passes', legs: ['livinallongo', 'falzarego'] },
  { id: 'home', name: 'Descent home', note: 'Valparola down to Corvara', legs: ['valparola', 'labadia'] }
];
