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

app.use(express.urlencoded());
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
  let groupsHtml = '';

  for (const group of sortedGroups) {
    const songNames = groupsMap.get(group).sort();
    let linksHtml = '';
    for (const songName of songNames) {
      linksHtml += `<a target="_blank" href="${sheetUrl(group, songName)}">${songName}</a><br/>\n`;
    }
    groupsHtml += `<details><summary>${group}</summary>\n${linksHtml}</details>\n`;
  }

  const html = fs.readFileSync('index.html', 'utf-8')
    .replace('{{COLUMNS}}', groupsHtml);

  res.send(html);
});

app.get('/sheet', async (req, res) => {

  const { group, name, offset = '0' } = req.query;
  
  const file = bucket.file(`${group}/${name}`);
  const [exists] = await file.exists();
  if (!exists) {
    res.send("Song not found!");
    return;
  }

  const snapshot = await file.download();
  const code = snapshot[0].toString('utf-8');
  const html = renderSheet(name, code, offset);
  res.send(html);
});

app.post('/sheet', async (req, res) => {

  const { group, name, offset = '0' } = req.query;
  const { code } = req.body;

  const file = bucket.file(`${group}/${name}`);
  await file.save(code, {
    contentType: 'text/plain; charset=utf-8',
    resumable: false
  });

  const html = renderSheet(name, code, offset);
  res.send(html);
});

app.get('/create', async (req, res) => {

  const html = fs.readFileSync('create.html', 'utf-8');
  res.send(html);
});

app.post('/create', async (req, res) => {

  const { group = req.query.group, name = req.query.name, code } = req.body;

  const file = bucket.file(`${group}/${name}`);
  await file.save(code, {
    contentType: 'text/plain; charset=utf-8',
    resumable: false
  });
  
  res.redirect(sheetUrl(group, name));
});

function sheetUrl(group, name) {
  return `/sheet?group=${encodeURIComponent(group)}&name=${encodeURIComponent(name)}`;
}

function renderSheet(name, code, offset) {

  let sheet;
  let sounds = [];

  try {
    const scaleOffset = parseInt(offset);
    const song = decodeSong(code);
    sheet = renderSong(song, scaleOffset);
    sounds = extractSounds(song);
  } catch (err) {
    sheet = err.toString();
  }

  return fs.readFileSync('sheet.html', 'utf-8')
    .replace('{{NAME}}', name)
    .replace('{{SHEET}}', sheet)
    .replace('{{CODE}}', code)
    .replace('{{SOUNDS}}', JSON.stringify(sounds));
}


if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`listening at http://localhost:${PORT}/`);
  });
}

module.exports = app;
