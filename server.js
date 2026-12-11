const express = require('express');
const fs = require('fs');
const { Storage } = require('@google-cloud/storage');
const { decodeSong, extractSounds } = require('./parser');
const { renderSong } = require('./render');

const app = express();
const PORT = process.env.PORT || 8080;
const BUCKET_NAME = process.env.BUCKET_NAME || 'erns-songs';

const storage = new Storage();
const bucket = storage.bucket(BUCKET_NAME);

app.use(express.json());
app.use(express.static('public'));


app.get('/', async (req, res) => {

  const groupsMap = new Map();
  const [files] = await bucket.getFiles();

  for (const file of files) {
    if (file.name.endsWith('/')) continue;
    const slashIndex = file.name.indexOf('/');
    if (slashIndex === -1) continue;
    const group = file.name.substring(0, slashIndex);
    const name = file.name.substring(slashIndex + 1);

    if (!groupsMap.has(group)) groupsMap.set(group, []);
    groupsMap.get(group).push(name);
  }

  const sortedGroups = Array.from(groupsMap.keys()).sort((a, b) => {
    return groupsMap.get(b).length - groupsMap.get(a).length || a.localeCompare(b);
  });
  let colsHtml = '';

  for (const group of sortedGroups) {
    const songNames = groupsMap.get(group).sort();
    let linksHtml = '';
    for (const songName of songNames) {
      linksHtml += `<a target="_blank" href="sheet?group=${encodeURIComponent(group)}&name=${encodeURIComponent(songName)}">${songName}</a><br/>\n`;
    }
    colsHtml += `<div class="col"><h2>${group}</h2>\n${linksHtml}</div>\n`;
  }

  const html = fs.readFileSync('index.html', 'utf-8')
    .replace('{{COLUMNS}}', colsHtml);

  res.send(html);
});

async function saveCode(group, name, code) {

  const file = bucket.file(`${group}/${name}`);
  await file.save(code, {
    contentType: 'text/plain; charset=utf-8',
    resumable: false
  });
}

async function loadCode(group, name) {

  const file = bucket.file(`${group}/${name}`);
  const [exists] = await file.exists();
  if (!exists) return null;
  const snapshot = await file.download();
  return snapshot[0].toString('utf-8');
}

function renderSheet(name, code, offset) {

  let sheet = "Song not found!";
  let sounds = [];

  if (code) {
    try {
      const scaleOffset = parseInt(offset);
      const song = decodeSong(code);
      sheet = renderSong(song, scaleOffset);
      sounds = extractSounds(song);
    } catch (err) {
      sheet = err.toString();
    }
  }

  return fs.readFileSync('sheet.html', 'utf-8')
    .replace('{{NAME}}', name)
    .replace('{{SHEET}}', sheet)
    .replace('{{CODE}}', code)
    .replace('{{SOUNDS}}', JSON.stringify(sounds));
}


app.get('/sheet', async (req, res) => {
  const { group, name, offset = '0' } = req.query;
  const code = await loadCode(group, name);
  const html = renderSheet(name, code, offset);
  res.send(html);
});

app.post('/sheet', async (req, res) => {
  const { group, name, offset = '0' } = req.query;
  const code = req.body.replaceAll("\r\n", "\n");
  await saveCode(group, name, code);
  const html = renderSheet(name, code, offset);
  res.send(html);
});

app.get('/create', async (req, res) => {
  const html = fs.readFileSync('create.html', 'utf-8');
  res.send(html);
});

app.post('/create', async (req, res) => {
  // TODO: form fields!
  // TODO: extract MusicXML on server side?
  const { group, name } = req.query;
  const code = req.body.replaceAll("\r\n", "\n");
  await saveCode(group, name, code);
  res.send("Created.");
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`listening at http://localhost:${PORT}/`);
  });
}

module.exports = app;
