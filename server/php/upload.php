<?php
/**
 * Binovar Recorder — receiver for your own server (VPS).
 * Free for personal use (PolyForm Noncommercial 1.0.0, see LICENSE.md). Made by binovar.ai — https://binovar.ai
 *
 * 1. Copy this file to your server, e.g. https://your-server.com/recorder/upload.php
 * 2. Set a long random token below (or in the BINOVAR_RECORDER_TOKEN environment variable).
 * 3. In the app: Settings → Upload URL = this file's address, Token = the same token.
 *
 * Each recording is saved in ./recordings/<id>/ :
 *   recording.json   transcript, summary, next steps, markers…
 *   transcript.txt   plain text with timestamps
 *   part-000.webm…   the audio parts
 *   screen.webm      the screen video (if it was recorded)
 *
 * PHP 7.4+. If you upload screen videos, raise upload_max_filesize and
 * post_max_size in php.ini (e.g. 2G) and the web server's body limit
 * (nginx: client_max_body_size 2G;).
 */

$TOKEN = getenv('BINOVAR_RECORDER_TOKEN') ?: 'change-me-to-a-long-random-token';
$STORAGE = __DIR__ . '/recordings';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

function out($code, $data) { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE); exit; }

if ($TOKEN === 'change-me-to-a-long-random-token') out(500, ['ok' => false, 'error' => 'Set the token in upload.php first']);

$auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
if (!$auth && function_exists('getallheaders')) { $h = array_change_key_case(getallheaders(), CASE_LOWER); $auth = $h['authorization'] ?? ''; }
$given = preg_match('/^Bearer\s+(.+)$/i', $auth, $m) ? trim($m[1]) : '';
if (!hash_equals($TOKEN, $given)) out(401, ['ok' => false, 'error' => 'Invalid token']);

// "Test connection" in the app
if ($_SERVER['REQUEST_METHOD'] === 'GET') out(200, ['ok' => true, 'app' => 'binovar-recorder']);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['ok' => false, 'error' => 'Method not allowed']);

$id = preg_replace('/[^A-Za-z0-9_-]/', '', $_POST['id'] ?? '');
if ($id === '') out(400, ['ok' => false, 'error' => 'Missing id (is the upload bigger than post_max_size?)']);

$dir = $STORAGE . '/' . $id;
if (!is_dir($dir) && !mkdir($dir, 0750, true)) out(500, ['ok' => false, 'error' => 'Cannot create folder']);
if (!file_exists($STORAGE . '/.htaccess')) @file_put_contents($STORAGE . '/.htaccess', "Require all denied\n");

$allowed = ['webm', 'm4a', 'ogg', 'mp4', 'json', 'txt'];
$saved = [];
$save = function ($tmp, $name) use ($dir, $allowed, &$saved) {
    $name = basename($name);
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    if (!in_array($ext, $allowed, true) || !preg_match('/^[A-Za-z0-9._-]+$/', $name)) return;
    if (is_uploaded_file($tmp) && move_uploaded_file($tmp, $dir . '/' . $name)) $saved[] = $name;
};

foreach (['meta', 'transcript', 'screen'] as $f) {
    if (!empty($_FILES[$f]) && $_FILES[$f]['error'] === UPLOAD_ERR_OK) $save($_FILES[$f]['tmp_name'], $_FILES[$f]['name']);
}
if (!empty($_FILES['audio']['name']) && is_array($_FILES['audio']['name'])) {
    foreach ($_FILES['audio']['name'] as $i => $n) {
        if ($_FILES['audio']['error'][$i] === UPLOAD_ERR_OK) $save($_FILES['audio']['tmp_name'][$i], $n);
    }
}

out(200, ['ok' => true, 'id' => $id, 'files' => $saved]);
