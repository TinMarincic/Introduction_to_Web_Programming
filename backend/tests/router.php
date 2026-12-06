<?php
// Router for PHP's built-in server that behaves like public/.htaccess.
// Usage (from backend/): php -S 127.0.0.1:8000 tests/router.php
declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

// Development only: serve files written by STORAGE_DRIVER=local under /media/.
$mediaRoot = getenv('STORAGE_LOCAL_PATH');
if ($mediaRoot && str_starts_with($path, '/media/') && getenv('APP_ENV') !== 'production') {
    $file = realpath($mediaRoot . '/' . substr($path, 7));
    $root = realpath($mediaRoot);
    if ($file !== false && $root !== false && str_starts_with($file, $root . DIRECTORY_SEPARATOR) && is_file($file)) {
        header('Content-Type: ' . (mime_content_type($file) ?: 'application/octet-stream'));
        readfile($file);
        return true;
    }
}

$_SERVER['SCRIPT_NAME'] = '/index.php';
$_SERVER['SCRIPT_FILENAME'] = __DIR__ . '/../public/index.php';
$_SERVER['PHP_SELF'] = '/index.php';
require __DIR__ . '/../public/index.php';
