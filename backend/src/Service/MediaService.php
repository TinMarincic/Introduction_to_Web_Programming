<?php

declare(strict_types=1);

namespace UniSport\Service;

use Throwable;
use UniSport\Dao\UserDao;
use UniSport\Http\ApiException;
use UniSport\Storage\StorageFactory;
use UniSport\Storage\Upload;

/** Gallery and instructor photos in object storage. */
final class MediaService
{
    private const GALLERY_PREFIX = 'gallery/';
    private const CACHE_TTL = 300;

    /** @return list<array{key:string, url:string, type:string}> */
    public function listGallery(): array
    {
        $cacheFile = $this->cacheFile();
        if (is_file($cacheFile) && filemtime($cacheFile) > time() - self::CACHE_TTL) {
            $cached = json_decode((string) file_get_contents($cacheFile), true);
            if (is_array($cached)) {
                return $cached;
            }
        }
        $storage = StorageFactory::get();
        $items = [];
        foreach ($storage->list(self::GALLERY_PREFIX) as $key) {
            if ($key === self::GALLERY_PREFIX || !preg_match('#^gallery/[A-Za-z0-9._-]+$#', $key)) {
                continue;
            }
            $ext = strtolower(pathinfo($key, PATHINFO_EXTENSION));
            $type = in_array($ext, ['mp4', 'webm'], true) ? 'video' : (in_array($ext, ['jpg', 'jpeg', 'png', 'webp'], true) ? 'image' : null);
            if ($type === null) {
                continue;
            }
            $items[] = ['key' => $key, 'url' => $storage->publicUrl($key), 'type' => $type];
        }
        // Newest first (keys start with a unix timestamp for uploads made by this app).
        usort($items, static fn(array $a, array $b): int => strcmp($b['key'], $a['key']));
        @file_put_contents($cacheFile, json_encode($items), LOCK_EX);
        return $items;
    }

    /**
     * @return array{items:list<array{key:string, url:string, type:string}>, rejected:list<array{name:string, error:string}>}
     */
    public function uploadGallery(): array
    {
        // Accepts both <input name="media"> and <input name="media[]" multiple>.
        $files = Upload::files('media');
        if ($files === []) {
            throw ApiException::badRequest('Niste odabrali nijedan fajl.', 'no_files');
        }
        if (count($files) > 20) {
            throw ApiException::badRequest('Najviše 20 fajlova odjednom.', 'too_many_files');
        }
        $storage = StorageFactory::get();
        $items = [];
        $rejected = [];
        foreach ($files as $file) {
            $name = mb_substr(basename((string) ($file['name'] ?? 'fajl')), 0, 120);
            try {
                $upload = Upload::validate($file, true);
                $upload = Upload::normaliseImage($upload, 1600);
                $key = self::GALLERY_PREFIX . time() . '_' . bin2hex(random_bytes(6)) . '.' . $upload['ext'];
                try {
                    $url = $storage->put($key, $upload['path'], $upload['mime']);
                } finally {
                    if ($upload['temp']) {
                        @unlink($upload['path']);
                    }
                }
                $items[] = ['key' => $key, 'url' => $url, 'type' => $upload['kind']];
            } catch (ApiException $e) {
                $rejected[] = ['name' => $name, 'error' => $e->getMessage()];
            }
        }
        $this->clearCache();
        if ($items === [] && $rejected !== []) {
            throw ApiException::badRequest($rejected[0]['error'], 'upload_rejected');
        }
        return ['items' => $items, 'rejected' => $rejected];
    }

    public function deleteGallery(mixed $key): void
    {
        if (!is_string($key) || !preg_match('#^gallery/[A-Za-z0-9._-]{1,200}$#', $key)) {
            throw ApiException::badRequest('Neispravan ključ fajla.', 'invalid_key');
        }
        StorageFactory::get()->delete($key);
        $this->clearCache();
    }

    /**
     * Validates the optional instructor image without storing it (so a bad
     * file is rejected before the instructor row is created).
     *
     * @return array{path:string, mime:string, ext:string, kind:string, temp:bool}|null
     */
    public function prepareInstructorImage(): ?array
    {
        $files = Upload::files('image');
        if ($files === [] || (int) ($files[0]['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            return null;
        }
        $upload = Upload::validate($files[0], false);
        return Upload::normaliseImage($upload, 800);
    }

    /** @param array{path:string, mime:string, ext:string, kind:string, temp:bool} $upload */
    public function storeInstructorImage(int $instructorId, array $upload): string
    {
        $key = 'instructors/instructor_' . $instructorId . '_' . time() . '_' . bin2hex(random_bytes(4)) . '.' . $upload['ext'];
        try {
            $url = StorageFactory::get()->put($key, $upload['path'], $upload['mime']);
        } finally {
            if ($upload['temp']) {
                @unlink($upload['path']);
            }
        }
        (new UserDao())->setImageUrl($instructorId, $url);
        return $url;
    }

    /** Best-effort variant used after creating an instructor. */
    public function tryStoreInstructorImage(int $instructorId, array $upload): ?string
    {
        try {
            return $this->storeInstructorImage($instructorId, $upload);
        } catch (Throwable $e) {
            error_log('[unisport] instructor image upload failed: ' . $e->getMessage());
            return null;
        }
    }

    private function cacheFile(): string
    {
        return sys_get_temp_dir() . '/unisport-gallery-' . md5((string) getenv('S3_BUCKET') . (string) getenv('STORAGE_LOCAL_PATH')) . '.json';
    }

    private function clearCache(): void
    {
        @unlink($this->cacheFile());
    }
}
