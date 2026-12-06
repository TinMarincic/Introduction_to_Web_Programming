<?php

declare(strict_types=1);

namespace UniSport\Storage;

use DateTimeImmutable;
use DateTimeZone;

/**
 * AWS Signature Version 4 (header-based) signer.
 *
 * Implements https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html
 * for S3-style requests: each path segment is URI-encoded once (S3 does not
 * double-encode or normalise paths). Verified in tests/php against the AWS
 * SigV4 test suite vectors and the S3 documentation examples.
 */
final class SigV4Signer
{
    public const EMPTY_PAYLOAD_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    public const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';

    public function __construct(
        private readonly string $accessKey,
        #[\SensitiveParameter] private readonly string $secretKey,
        private readonly string $region,
        private readonly string $service = 's3'
    ) {
    }

    /**
     * Returns the headers to send: the given headers plus x-amz-date and
     * Authorization. $headers must include Host.
     *
     * @param array<string, string> $headers
     * @return array<string, string>
     */
    public function sign(string $method, string $path, string $query, array $headers, string $payloadHash, ?DateTimeImmutable $now = null): array
    {
        $now = ($now ?? new DateTimeImmutable('now'))->setTimezone(new DateTimeZone('UTC'));
        $amzDate = $now->format('Ymd\THis\Z');
        $date = $now->format('Ymd');

        $headers = $this->withoutHeader($headers, 'x-amz-date');
        $headers['x-amz-date'] = $amzDate;

        [$canonicalHeaders, $signedHeaders] = $this->canonicalHeaders($headers);
        $canonicalRequest = $this->canonicalRequest($method, $path, $query, $canonicalHeaders, $signedHeaders, $payloadHash);

        $scope = "{$date}/{$this->region}/{$this->service}/aws4_request";
        $stringToSign = "AWS4-HMAC-SHA256\n{$amzDate}\n{$scope}\n" . hash('sha256', $canonicalRequest);
        $signature = hash_hmac('sha256', $stringToSign, $this->signingKey($date));

        $headers['Authorization'] = sprintf(
            'AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s',
            $this->accessKey,
            $scope,
            $signedHeaders,
            $signature
        );
        return $headers;
    }

    public function canonicalRequest(string $method, string $path, string $query, string $canonicalHeaders, string $signedHeaders, string $payloadHash): string
    {
        return strtoupper($method) . "\n"
            . self::canonicalUri($path) . "\n"
            . self::canonicalQuery($query) . "\n"
            . $canonicalHeaders . "\n"
            . $signedHeaders . "\n"
            . $payloadHash;
    }

    /**
     * @param array<string, string> $headers
     * @return array{0:string, 1:string} canonical header block (each line ends in \n) and signed header list
     */
    public function canonicalHeaders(array $headers): array
    {
        $normalised = [];
        foreach ($headers as $name => $value) {
            $key = strtolower(trim((string) $name));
            $clean = (string) preg_replace('/\s+/', ' ', trim((string) $value));
            $normalised[$key] = isset($normalised[$key]) ? $normalised[$key] . ',' . $clean : $clean;
        }
        ksort($normalised, SORT_STRING);
        $block = '';
        foreach ($normalised as $name => $value) {
            $block .= $name . ':' . $value . "\n";
        }
        return [$block, implode(';', array_keys($normalised))];
    }

    /**
     * S3 style: $path is the raw (unencoded) path; every segment is
     * URI-encoded once and slashes are kept. The same string must be used
     * as the request path.
     */
    public static function canonicalUri(string $path): string
    {
        if ($path === '' || $path === '/') {
            return '/';
        }
        $segments = explode('/', $path);
        $encoded = array_map(static fn(string $s): string => rawurlencode($s), $segments);
        $uri = implode('/', $encoded);
        return str_starts_with($uri, '/') ? $uri : '/' . $uri;
    }

    public static function canonicalQuery(string $query): string
    {
        if ($query === '') {
            return '';
        }
        $pairs = [];
        foreach (explode('&', $query) as $part) {
            if ($part === '') {
                continue;
            }
            $kv = explode('=', $part, 2);
            $key = rawurlencode(rawurldecode($kv[0]));
            $value = rawurlencode(rawurldecode($kv[1] ?? ''));
            $pairs[] = [$key, $value];
        }
        usort($pairs, static function (array $a, array $b): int {
            $byKey = strcmp($a[0], $b[0]);
            return $byKey !== 0 ? $byKey : strcmp($a[1], $b[1]);
        });
        return implode('&', array_map(static fn(array $p): string => $p[0] . '=' . $p[1], $pairs));
    }

    private function signingKey(string $date): string
    {
        $kDate = hash_hmac('sha256', $date, 'AWS4' . $this->secretKey, true);
        $kRegion = hash_hmac('sha256', $this->region, $kDate, true);
        $kService = hash_hmac('sha256', $this->service, $kRegion, true);
        return hash_hmac('sha256', 'aws4_request', $kService, true);
    }

    /**
     * @param array<string, string> $headers
     * @return array<string, string>
     */
    private function withoutHeader(array $headers, string $name): array
    {
        foreach (array_keys($headers) as $key) {
            if (strcasecmp((string) $key, $name) === 0) {
                unset($headers[$key]);
            }
        }
        return $headers;
    }
}
