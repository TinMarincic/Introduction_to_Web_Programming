<?php

declare(strict_types=1);

namespace UniSport\Storage;

use finfo;
use UniSport\Http\ApiException;

/**
 * Validates an uploaded file by its real content (finfo), never by the
 * client-supplied name or Content-Type, and normalises images with GD.
 */
final class Upload
{
    public const IMAGE_TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    public const VIDEO_TYPES = ['video/mp4' => 'mp4', 'video/webm' => 'webm'];
    public const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    public const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
    /**
     * Decoding takes about 5 bytes per pixel in GD; 24 MP is ~120 MB, well
     * inside memory_limit = 256M (rotation happens after resizing, on the
     * small copy). Larger photos are refused with a clear message.
     */
    public const MAX_PIXELS = 24_000_000;

    /**
     * @param array{name?:string, type?:string, tmp_name?:string, error?:int, size?:int} $file
     * @return array{path:string, mime:string, ext:string, kind:string, temp:bool}
     */
    public static function validate(array $file, bool $allowVideo): array
    {
        $error = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
            throw ApiException::badRequest('Fajl je prevelik.', 'file_too_large');
        }
        if ($error !== UPLOAD_ERR_OK) {
            throw ApiException::badRequest('Fajl nije uspješno poslan.', 'upload_failed');
        }
        $tmp = (string) ($file['tmp_name'] ?? '');
        if ($tmp === '' || !is_uploaded_file($tmp)) {
            throw ApiException::badRequest('Fajl nije uspješno poslan.', 'upload_failed');
        }
        $size = (int) filesize($tmp);
        $mime = (string) (new finfo(FILEINFO_MIME_TYPE))->file($tmp);

        if (isset(self::IMAGE_TYPES[$mime])) {
            if ($size > self::MAX_IMAGE_BYTES) {
                throw ApiException::badRequest('Slika je prevelika (najviše 10 MB).', 'file_too_large');
            }
            $info = @getimagesize($tmp);
            if ($info === false || $info[0] < 1 || $info[1] < 1) {
                throw ApiException::badRequest('Fajl nije ispravna slika.', 'invalid_file');
            }
            if ($info[0] * $info[1] > self::MAX_PIXELS) {
                throw ApiException::badRequest('Slika ima previše piksela (najviše 24 MP). Smanjite je i pokušajte ponovo.', 'file_too_large');
            }
            return ['path' => $tmp, 'mime' => $mime, 'ext' => self::IMAGE_TYPES[$mime], 'kind' => 'image', 'temp' => false];
        }
        if ($allowVideo && isset(self::VIDEO_TYPES[$mime])) {
            if ($size > self::MAX_VIDEO_BYTES) {
                throw ApiException::badRequest('Video je prevelik (najviše 50 MB).', 'file_too_large');
            }
            return ['path' => $tmp, 'mime' => $mime, 'ext' => self::VIDEO_TYPES[$mime], 'kind' => 'video', 'temp' => false];
        }
        throw ApiException::badRequest(
            $allowVideo ? 'Dozvoljene su samo slike (JPG, PNG, WebP) i video (MP4, WebM).' : 'Dozvoljene su samo slike (JPG, PNG, WebP).',
            'invalid_file_type'
        );
    }

    /**
     * Re-encodes an image (strips EXIF/GPS metadata, limits dimensions).
     * Returns the validated array pointing at a new temp file, or the input
     * unchanged when GD is unavailable.
     *
     * @param array{path:string, mime:string, ext:string, kind:string, temp:bool} $upload
     * @return array{path:string, mime:string, ext:string, kind:string, temp:bool}
     */
    public static function normaliseImage(array $upload, int $maxDimension): array
    {
        if ($upload['kind'] !== 'image' || !function_exists('imagecreatetruecolor')) {
            return $upload;
        }
        $src = match ($upload['mime']) {
            'image/jpeg' => @imagecreatefromjpeg($upload['path']),
            'image/png' => @imagecreatefrompng($upload['path']),
            'image/webp' => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($upload['path']) : false,
            default => false,
        };
        if ($src === false) {
            throw ApiException::badRequest('Fajl nije ispravna slika.', 'invalid_file');
        }
        // Resize first, free the full-size image, then rotate the small copy:
        // rotating a 24 MP photo would need a second full-size buffer.
        $w = imagesx($src);
        $h = imagesy($src);
        $scale = min(1, $maxDimension / max($w, $h));
        $nw = max(1, (int) round($w * $scale));
        $nh = max(1, (int) round($h * $scale));
        $dst = imagecreatetruecolor($nw, $nh);
        if ($upload['mime'] !== 'image/jpeg') {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
        }
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
        unset($src);
        if ($upload['mime'] === 'image/jpeg' && function_exists('exif_read_data')) {
            $dst = self::applyExifOrientation($dst, $upload['path']);
        }

        $out = tempnam(sys_get_temp_dir(), 'usimg');
        $ok = match ($upload['mime']) {
            'image/jpeg' => imagejpeg($dst, $out, 85),
            'image/png' => imagepng($dst, $out, 6),
            'image/webp' => function_exists('imagewebp') ? imagewebp($dst, $out, 85) : false,
            default => false,
        };
        if (!$ok) {
            @unlink($out);
            throw new \RuntimeException('Image encoding failed');
        }
        return ['path' => $out, 'mime' => $upload['mime'], 'ext' => $upload['ext'], 'kind' => 'image', 'temp' => true];
    }

    /** @param \GdImage $img */
    private static function applyExifOrientation($img, string $path)
    {
        $exif = @exif_read_data($path);
        $orientation = is_array($exif) ? (int) ($exif['Orientation'] ?? 1) : 1;
        $rotated = match ($orientation) {
            3 => imagerotate($img, 180, 0),
            6 => imagerotate($img, -90, 0),
            8 => imagerotate($img, 90, 0),
            default => $img,
        };
        return $rotated === false ? $img : $rotated;
    }

    /**
     * Normalises $_FILES['field'] (single or multiple) to a list of file arrays.
     *
     * @return list<array<string, mixed>>
     */
    public static function files(string $field): array
    {
        $entry = $_FILES[$field] ?? null;
        if (!is_array($entry) || !isset($entry['name'])) {
            return [];
        }
        if (!is_array($entry['name'])) {
            return [$entry];
        }
        $files = [];
        foreach (array_keys($entry['name']) as $i) {
            $files[] = [
                'name' => $entry['name'][$i] ?? '',
                'type' => $entry['type'][$i] ?? '',
                'tmp_name' => $entry['tmp_name'][$i] ?? '',
                'error' => $entry['error'][$i] ?? UPLOAD_ERR_NO_FILE,
                'size' => $entry['size'][$i] ?? 0,
            ];
        }
        return $files;
    }
}
