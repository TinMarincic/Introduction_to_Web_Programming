<?php

declare(strict_types=1);

namespace UniSport\Storage;

use RuntimeException;
use SimpleXMLElement;

/**
 * Minimal S3-compatible client (PutObject, DeleteObject, ListObjectsV2)
 * using ext-curl and SigV4. Replaces aws/aws-sdk-php, which pulled in
 * guzzle, psr7 and jmespath with open advisories.
 *
 * Works with Cloudflare R2 (region "auto", path-style), DigitalOcean
 * Spaces, Backblaze B2 and AWS S3.
 */
final class S3Client
{
    private SigV4Signer $signer;
    private string $scheme;
    private string $host;
    private ?int $port;
    private string $basePath;

    public function __construct(
        string $endpoint,
        string $region,
        string $accessKey,
        #[\SensitiveParameter] string $secretKey,
        private readonly string $bucket,
        private readonly bool $pathStyle = true,
        private readonly int $timeout = 60
    ) {
        $parts = parse_url($endpoint);
        if ($parts === false || empty($parts['host']) || !in_array($parts['scheme'] ?? '', ['https', 'http'], true)) {
            throw new RuntimeException('Invalid S3 endpoint');
        }
        if (!preg_match('/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]\z/', $bucket)) {
            throw new RuntimeException('Invalid bucket name');
        }
        $this->scheme = $parts['scheme'];
        $this->host = $parts['host'];
        $defaultPort = $this->scheme === 'https' ? 443 : 80;
        $this->port = isset($parts['port']) && (int) $parts['port'] !== $defaultPort ? (int) $parts['port'] : null;
        $this->basePath = rtrim($parts['path'] ?? '', '/');
        $this->signer = new SigV4Signer($accessKey, $secretKey, $region, 's3');
    }

    public function putObject(string $key, string $localPath, string $contentType, ?string $cacheControl = null): void
    {
        $size = filesize($localPath);
        $hash = hash_file('sha256', $localPath);
        if ($size === false || $hash === false) {
            throw new RuntimeException('Cannot read file for upload');
        }
        $headers = [
            'content-type' => $contentType,
            'x-amz-content-sha256' => $hash,
        ];
        if ($cacheControl !== null) {
            $headers['cache-control'] = $cacheControl;
        }
        $fh = fopen($localPath, 'rb');
        if ($fh === false) {
            throw new RuntimeException('Cannot read file for upload');
        }
        try {
            $this->request('PUT', $key, [], $headers, $hash, [
                CURLOPT_UPLOAD => true,
                CURLOPT_INFILE => $fh,
                CURLOPT_INFILESIZE => $size,
            ]);
        } finally {
            fclose($fh);
        }
    }

    public function deleteObject(string $key): void
    {
        $this->request('DELETE', $key, [], ['x-amz-content-sha256' => SigV4Signer::EMPTY_PAYLOAD_HASH], SigV4Signer::EMPTY_PAYLOAD_HASH);
    }

    /**
     * @return array{keys:list<string>, next:?string}
     */
    public function listObjectsV2(string $prefix, ?string $continuationToken = null, int $maxKeys = 1000): array
    {
        $query = ['list-type' => '2', 'max-keys' => (string) $maxKeys, 'prefix' => $prefix];
        if ($continuationToken !== null) {
            $query['continuation-token'] = $continuationToken;
        }
        $body = $this->request('GET', '', $query, ['x-amz-content-sha256' => SigV4Signer::EMPTY_PAYLOAD_HASH], SigV4Signer::EMPTY_PAYLOAD_HASH);
        $xml = $this->parseXml($body);
        $keys = [];
        foreach ($xml->Contents as $item) {
            $keys[] = (string) $item->Key;
        }
        $truncated = strtolower((string) $xml->IsTruncated) === 'true';
        $next = $truncated && (string) $xml->NextContinuationToken !== '' ? (string) $xml->NextContinuationToken : null;
        return ['keys' => $keys, 'next' => $next];
    }

    /** @return list<string> */
    public function listAll(string $prefix, int $limit = 5000): array
    {
        $keys = [];
        $token = null;
        do {
            $page = $this->listObjectsV2($prefix, $token);
            array_push($keys, ...$page['keys']);
            $token = $page['next'];
        } while ($token !== null && count($keys) < $limit);
        return $keys;
    }

    /**
     * @param array<string, string> $query raw (unencoded) parameters
     * @param array<string, string> $headers lower-case names
     * @param array<int, mixed> $curlOptions
     */
    private function request(string $method, string $key, array $query, array $headers, string $payloadHash, array $curlOptions = []): string
    {
        if ($key !== '' && !self::validKey($key)) {
            throw new RuntimeException('Invalid object key');
        }
        $hostHeader = $this->pathStyle ? $this->host : $this->bucket . '.' . $this->host;
        if ($this->port !== null) {
            $hostHeader .= ':' . $this->port;
        }
        $rawPath = $this->basePath . ($this->pathStyle ? '/' . $this->bucket : '') . '/' . $key;
        $encodedPath = SigV4Signer::canonicalUri($rawPath);

        $queryString = implode('&', array_map(
            static fn(string $k, string $v): string => rawurlencode($k) . '=' . rawurlencode($v),
            array_keys($query),
            array_values($query)
        ));

        $headers['host'] = $hostHeader;
        $signed = $this->signer->sign($method, $rawPath, $queryString, $headers, $payloadHash);

        $url = $this->scheme . '://' . $hostHeader . $encodedPath . ($queryString !== '' ? '?' . $queryString : '');
        $headerLines = ['Expect:'];
        foreach ($signed as $name => $value) {
            if (strcasecmp($name, 'host') === 0) {
                continue; // curl sends Host from the URL (same value)
            }
            $headerLines[] = $name . ': ' . $value;
        }

        $ch = curl_init($url);
        curl_setopt_array($ch, $curlOptions + [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headerLines,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => $this->timeout,
            CURLOPT_FOLLOWLOCATION => false,
            // Send the path exactly as signed (no dot-segment normalisation).
            CURLOPT_PATH_AS_IS => true,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ]);
        $body = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);

        if ($body === false) {
            throw new RuntimeException('S3 request failed: ' . $error);
        }
        if ($status < 200 || $status >= 300) {
            $code = '';
            if (is_string($body) && str_contains($body, '<Code>') && preg_match('#<Code>([^<]{1,100})</Code>#', $body, $m)) {
                $code = $m[1];
            }
            throw new RuntimeException(sprintf('S3 %s %s failed with HTTP %d %s', $method, $key === '' ? '(bucket)' : $key, $status, $code));
        }
        return (string) $body;
    }

    /** Safe characters only; no empty, '.' or '..' segments; no leading slash. */
    public static function validKey(string $key): bool
    {
        if (!preg_match('#^[A-Za-z0-9._/-]{1,512}\z#', $key)) {
            return false;
        }
        foreach (explode('/', $key) as $segment) {
            if ($segment === '' || $segment === '.' || $segment === '..') {
                return false;
            }
        }
        return true;
    }

    private function parseXml(string $body): SimpleXMLElement
    {
        $previous = libxml_use_internal_errors(true);
        try {
            $xml = simplexml_load_string($body, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOCDATA);
        } finally {
            libxml_use_internal_errors($previous);
        }
        if ($xml === false) {
            throw new RuntimeException('Invalid XML from S3');
        }
        return $xml;
    }
}
