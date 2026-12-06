<?php

declare(strict_types=1);

namespace UniSport\Storage;

use RuntimeException;

/** Stores files on the local disk (development and tests only). */
final class LocalStorage implements Storage
{
    public function __construct(private readonly string $root, private readonly string $publicBaseUrl)
    {
        if (!is_dir($this->root) && !mkdir($this->root, 0775, true) && !is_dir($this->root)) {
            throw new RuntimeException('Cannot create local storage directory');
        }
    }

    public function put(string $key, string $localPath, string $contentType): string
    {
        $target = $this->path($key);
        $dir = dirname($target);
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new RuntimeException('Cannot create storage directory');
        }
        if (!copy($localPath, $target)) {
            throw new RuntimeException('Cannot store file');
        }
        return $this->publicUrl($key);
    }

    public function delete(string $key): void
    {
        $path = $this->path($key);
        if (is_file($path)) {
            unlink($path);
        }
    }

    public function list(string $prefix): array
    {
        $dir = $this->path(rtrim($prefix, '/'));
        if (!is_dir($dir)) {
            return [];
        }
        $keys = [];
        foreach (scandir($dir) ?: [] as $file) {
            if ($file !== '.' && $file !== '..' && is_file($dir . '/' . $file)) {
                $keys[] = rtrim($prefix, '/') . '/' . $file;
            }
        }
        sort($keys);
        return $keys;
    }

    public function publicUrl(string $key): string
    {
        return rtrim($this->publicBaseUrl, '/') . '/' . $key;
    }

    private function path(string $key): string
    {
        if (!preg_match('#^[A-Za-z0-9._/-]+$#', $key) || str_contains($key, '..')) {
            throw new RuntimeException('Invalid storage key');
        }
        return rtrim($this->root, '/') . '/' . $key;
    }
}
