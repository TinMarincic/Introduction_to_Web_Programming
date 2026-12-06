<?php

declare(strict_types=1);

namespace UniSport\Storage;

/** Storage backed by any S3-compatible bucket (Cloudflare R2 in production). */
final class S3Storage implements Storage
{
    public function __construct(
        private readonly S3Client $client,
        private readonly string $publicBaseUrl
    ) {
    }

    public function put(string $key, string $localPath, string $contentType): string
    {
        // No ACL header: R2 has no object ACLs; public access is configured on the bucket.
        $this->client->putObject($key, $localPath, $contentType, 'public, max-age=31536000, immutable');
        return $this->publicUrl($key);
    }

    public function delete(string $key): void
    {
        $this->client->deleteObject($key);
    }

    public function list(string $prefix): array
    {
        return $this->client->listAll($prefix);
    }

    public function publicUrl(string $key): string
    {
        return rtrim($this->publicBaseUrl, '/') . '/' . implode('/', array_map('rawurlencode', explode('/', $key)));
    }
}
