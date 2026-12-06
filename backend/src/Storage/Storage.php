<?php

declare(strict_types=1);

namespace UniSport\Storage;

interface Storage
{
    /** Stores a local file under $key and returns its public URL. */
    public function put(string $key, string $localPath, string $contentType): string;

    public function delete(string $key): void;

    /** @return list<string> keys under the prefix */
    public function list(string $prefix): array;

    public function publicUrl(string $key): string;
}
