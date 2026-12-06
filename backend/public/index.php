<?php

declare(strict_types=1);

// Front controller. This directory is the only web-reachable one: the web
// server's document root must point here, never at the backend root.

require __DIR__ . '/../vendor/autoload.php';

UniSport\App::run(dirname(__DIR__));
