<?php
declare(strict_types=1);

use UniSport\Storage\SigV4Signer;

/** Parses a raw HTTP request from the AWS test suite. */
function sigv4_parse_request(string $raw): array
{
    $raw = str_replace("\r\n", "\n", $raw);
    [$head, $body] = array_pad(explode("\n\n", $raw, 2), 2, '');
    $lines = explode("\n", $head);
    [$method, $target] = explode(' ', array_shift($lines));
    [$path, $query] = array_pad(explode('?', $target, 2), 2, '');
    $headers = [];
    foreach ($lines as $line) {
        if ($line === '') {
            continue;
        }
        [$name, $value] = explode(':', $line, 2);
        $headers[$name] = $value;
    }
    return [$method, $path, $query, $headers, $body];
}

$GLOBALS['TESTS']['sigv4 aws test suite vectors'] = function (): void {
    $dir = __DIR__ . '/../fixtures/sigv4';
    $count = 0;
    foreach (glob($dir . '/*', GLOB_ONLYDIR) as $case) {
        $name = basename($case);
        $ctx = json_decode(file_get_contents($case . '/context.json'), true);
        [$method, $path, $query, $headers, $body] = sigv4_parse_request(file_get_contents($case . '/request.txt'));
        $payloadHash = hash('sha256', $body);
        if ($ctx['sign_body']) {
            $headers['X-Amz-Content-Sha256'] = $payloadHash;
        }
        $signer = new SigV4Signer($ctx['credentials']['access_key_id'], $ctx['credentials']['secret_access_key'], $ctx['region'], $ctx['service']);
        $now = new DateTimeImmutable($ctx['timestamp']);

        $withDate = $headers + ['X-Amz-Date' => $now->format('Ymd\THis\Z')];
        [$block, $signedList] = $signer->canonicalHeaders($withDate);
        $creq = $signer->canonicalRequest($method, $path, $query, $block, $signedList, $payloadHash);
        T::eq(trim(file_get_contents($case . '/header-canonical-request.txt')), $creq, "{$name}: canonical request");

        $signed = $signer->sign($method, $path, $query, $headers, $payloadHash, $now);
        preg_match('/Signature=([0-9a-f]{64})/', $signed['Authorization'], $m);
        T::eq(trim(file_get_contents($case . '/header-signature.txt')), $m[1] ?? null, "{$name}: signature");
        $count++;
    }
    T::true($count >= 7, 'at least 7 AWS vectors were run');
};

$GLOBALS['TESTS']['sigv4 s3 documentation examples'] = function (): void {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html (example credentials)
    $signer = new SigV4Signer('AKIAIOSFODNN7EXAMPLE', 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'us-east-1', 's3');
    $now = new DateTimeImmutable('2013-05-24T00:00:00Z');
    $empty = SigV4Signer::EMPTY_PAYLOAD_HASH;
    $host = 'examplebucket.s3.amazonaws.com';
    $cases = [
        'GET Object' => ['GET', '/test.txt', '', ['Host' => $host, 'Range' => 'bytes=0-9', 'x-amz-content-sha256' => $empty], $empty,
            'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'],
        'PUT Object' => ['PUT', '/test$file.text', '', [
                'Host' => $host, 'Date' => 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class' => 'REDUCED_REDUNDANCY',
                'x-amz-content-sha256' => hash('sha256', 'Welcome to Amazon S3.'),
            ], hash('sha256', 'Welcome to Amazon S3.'),
            '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd'],
        'GET Bucket Lifecycle' => ['GET', '/', 'lifecycle', ['Host' => $host, 'x-amz-content-sha256' => $empty], $empty,
            'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543'],
        'GET Bucket (List Objects)' => ['GET', '/', 'max-keys=2&prefix=J', ['Host' => $host, 'x-amz-content-sha256' => $empty], $empty,
            '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'],
    ];
    T::eq('44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072', hash('sha256', 'Welcome to Amazon S3.'), 'S3 PUT example payload hash');
    foreach ($cases as $name => [$method, $path, $query, $headers, $payload, $expected]) {
        $signed = $signer->sign($method, $path, $query, $headers, $payload, $now);
        preg_match('/Signature=([0-9a-f]{64})/', $signed['Authorization'], $m);
        T::eq($expected, $m[1] ?? null, "S3 docs {$name}: signature");
    }
    T::eq('/test%24file.text', SigV4Signer::canonicalUri('/test$file.text'), 'S3 key encoding of $');
    T::eq('/bucket/gallery/a%20b.jpg', SigV4Signer::canonicalUri('/bucket/gallery/a b.jpg'), 'space is %20');
    T::eq('a=1&b=%2F&c=', SigV4Signer::canonicalQuery('c&b=/&a=1'), 'query sorting and slash encoding');
    T::eq('Param10=x&Param9=y', SigV4Signer::canonicalQuery('Param9=y&Param10=x'), 'query sort is byte order, not numeric');
};
