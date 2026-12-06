<?php

declare(strict_types=1);

namespace UniSport\Storage;

use RuntimeException;
use UniSport\Config;
use UniSport\Http\ApiException;

final class StorageFactory
{
    private static ?Storage $instance = null;

    public static function get(): Storage
    {
        if (self::$instance !== null) {
            return self::$instance;
        }
        $driver = Config::get('STORAGE_DRIVER', 's3');
        self::$instance = match ($driver) {
            's3' => new S3Storage(
                new S3Client(
                    Config::required('S3_ENDPOINT'),
                    Config::get('S3_REGION', 'auto'),
                    Config::required('S3_KEY'),
                    Config::required('S3_SECRET'),
                    Config::required('S3_BUCKET'),
                    Config::bool('S3_USE_PATH_STYLE', true)
                ),
                Config::required('S3_PUBLIC_BASE_URL')
            ),
            'local' => new LocalStorage(
                Config::get('STORAGE_LOCAL_PATH', sys_get_temp_dir() . '/unisport-storage'),
                Config::get('STORAGE_PUBLIC_BASE_URL', 'http://localhost:8000/media')
            ),
            'null' => throw new ApiException(503, 'Pohrana fajlova trenutno nije podešena.', 'storage_disabled'),
            default => throw new RuntimeException('Unknown STORAGE_DRIVER ' . $driver),
        };
        return self::$instance;
    }
}
