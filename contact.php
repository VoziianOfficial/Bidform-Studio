<?php
declare(strict_types=1);

/*
 * RECIPIENT: only "email" in config/config.js. No duplicate recipient here.
 * Change name/logo/favicon/tabName and public site text in that same config.
 * Keep config.js a JSON object assignment (double quotes, no comments/trailing commas).
 *
 * SENDING: fill these server-only settings once, or set CONTACT_* environment
 * variables in the PHP process. PHP does not automatically load .env files.
 * auto = SMTP when smtp_host is set, otherwise the server's configured mail().
 * Hostinger: smtp / smtp.hostinger.com / 465 / ssl (or 587 / tls).
 * Hetzner Cloud: use your mail provider's SMTP / 587 / tls.
 * DigitalOcean blocks SMTP 25/465/587: use resend over HTTPS / port 443,
 * with a Resend API key and a verified from_email, or a provider's available
 * alternative SMTP port. Cloudflare does not provide outgoing email delivery.
 *
 * from_email is the VERIFIED SENDER, not the recipient. Set it explicitly to
 * keep sending to any recipient later, including Gmail/Outlook addresses.
 * SPF/DKIM/DMARC must match your sending provider. Success means acceptance
 * by the mail service; receipt in an inbox requires a real post-deploy test.
 */
$delivery = [
    'transport' => 'auto', // auto, smtp, mail, resend
    'from_email' => '', // Empty: SMTP username (smtp), otherwise config.js email.
    'smtp_host' => '',
    'smtp_port' => 587,
    'smtp_encryption' => 'tls', // tls = STARTTLS; ssl = implicit TLS.
    'smtp_username' => '',
    'smtp_password' => '',
    'resend_api_key' => '',
];
foreach ($delivery as $key => $default) {
    $value = getenv('CONTACT_' . ($key === 'transport' ? 'MAIL_TRANSPORT' : strtoupper($key)));
    if ($value !== false) $delivery[$key] = $value;
}

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, max-age=0');
header('X-Content-Type-Options: nosniff');

function respond(int $status, bool $ok, string $error = ''): void
{
    http_response_code($status);
    echo json_encode(['ok' => $ok, 'error' => $error]);
    exit;
}

function field(string $key): string
{
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

function validMailbox($email): bool
{
    return is_string($email) && strlen($email) <= 254
        && !preg_match('/[\x00-\x20\x7f]/', $email)
        && filter_var($email, FILTER_VALIDATE_EMAIL) !== false
        && !preg_match('/\.(example|invalid|test|localhost)$/i', $email);
}

function textLength(string $value): int
{
    $length = preg_match_all('/./us', $value);
    return $length === false ? -1 : $length;
}

// RFC 2047 words stay within the 75-character limit, including for Cyrillic.
function mailHeaderText(string $text): string
{
    preg_match_all('/./us', $text, $characters);
    $chunks = [];
    $chunk = '';
    foreach ($characters[0] as $character) {
        if (strlen($chunk . $character) > 42) {
            $chunks[] = $chunk;
            $chunk = '';
        }
        $chunk .= $character;
    }
    if ($chunk !== '') $chunks[] = $chunk;
    return implode("\r\n ", array_map(static function (string $chunk): string {
        return '=?UTF-8?B?' . base64_encode($chunk) . '?=';
    }, $chunks));
}

function smtpReply($socket, array $expected): string
{
    $reply = '';
    for ($i = 0; $i < 100; $i++) {
        $line = fgets($socket, 1024);
        if ($line === false || !preg_match('/\A([0-9]{3})([ -])/', $line, $match)) {
            throw new RuntimeException('SMTP connection closed or timed out.');
        }
        $reply .= $line;
        if ($match[2] === ' ') {
            if (!in_array((int) $match[1], $expected, true)) {
                // Log the code only: provider replies may contain personal data.
                throw new RuntimeException('SMTP rejected a command with code ' . $match[1] . '.');
            }
            return $reply;
        }
    }
    throw new RuntimeException('Invalid SMTP response.');
}

function smtpWrite($socket, string $data): void
{
    while ($data !== '') {
        $written = fwrite($socket, $data);
        if ($written === false || $written === 0) {
            throw new RuntimeException('Could not write to the SMTP connection.');
        }
        $data = substr($data, $written);
    }
}

function smtpCommand($socket, string $command, array $expected): string
{
    smtpWrite($socket, $command . "\r\n");
    return smtpReply($socket, $expected);
}

function sendSmtp(array $settings, string $sender, string $recipient, string $message): void
{
    $host = trim($settings['smtp_host']);
    $port = filter_var($settings['smtp_port'], FILTER_VALIDATE_INT, [
        'options' => ['min_range' => 1, 'max_range' => 65535],
    ]);
    $encryption = strtolower(trim($settings['smtp_encryption']));
    $localRelay = in_array($host, ['localhost', '127.0.0.1'], true);
    if ($host === '' || !preg_match('/\A[a-z0-9.-]+\z/i', $host) || $port === false
        || (!in_array($encryption, ['tls', 'ssl'], true) && !($localRelay && $encryption === 'none'))) {
        throw new RuntimeException('Invalid SMTP host, port or encryption (use tls or ssl).');
    }
    $username = $settings['smtp_username'];
    $password = $settings['smtp_password'];
    if (($username === '') !== ($password === '')) {
        throw new RuntimeException('Both SMTP username and password are required for authentication.');
    }
    $context = stream_context_create(['ssl' => [
        'verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $host,
        'allow_self_signed' => false,
    ]]);
    $socket = @stream_socket_client(($encryption === 'ssl' ? 'tls' : 'tcp') . '://' . $host . ':' . $port, $errno, $error, 10, STREAM_CLIENT_CONNECT, $context);
    if ($socket === false) throw new RuntimeException('Could not connect to SMTP (code ' . $errno . ').');
    stream_set_timeout($socket, 10);
    try {
        smtpReply($socket, [220]);
        $capabilities = smtpCommand($socket, 'EHLO website.local', [250]);
        if ($encryption === 'tls') {
            smtpCommand($socket, 'STARTTLS', [220]);
            if (@stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) {
                throw new RuntimeException('SMTP TLS certificate verification or negotiation failed.');
            }
            $capabilities = smtpCommand($socket, 'EHLO website.local', [250]);
        }
        if ($username !== '') {
            if (preg_match('/^250[ -]AUTH[^\r\n]*\bPLAIN\b/im', $capabilities)) {
                $reply = smtpCommand($socket, 'AUTH PLAIN ' . base64_encode("\0" . $username . "\0" . $password), [235, 334]);
                if (substr($reply, 0, 3) === '334') {
                    smtpCommand($socket, base64_encode("\0" . $username . "\0" . $password), [235]);
                }
            } else {
                smtpCommand($socket, 'AUTH LOGIN', [334]);
                smtpCommand($socket, base64_encode($username), [334]);
                smtpCommand($socket, base64_encode($password), [235]);
            }
        }
        smtpCommand($socket, 'MAIL FROM:<' . $sender . '>', [250]);
        smtpCommand($socket, 'RCPT TO:<' . $recipient . '>', [250, 251]);
        smtpCommand($socket, 'DATA', [354]);
        // Dot-stuff the wire message. A final 250 confirms service acceptance.
        smtpWrite($socket, preg_replace('/^\./m', '..', $message) . ".\r\n");
        smtpReply($socket, [250]);
        // A disconnect after acceptance must not turn a sent message into a retry.
        @fwrite($socket, "QUIT\r\n");
    } finally {
        fclose($socket);
    }
}

function sendResend(array $settings, string $sender, string $recipient, string $replyTo, string $brand, string $subject, string $body): void
{
    $apiKey = $settings['resend_api_key'];
    if (!function_exists('curl_init') || $apiKey === '' || preg_match('/[\r\n]/', $apiKey)) {
        throw new RuntimeException('Resend requires PHP cURL and CONTACT_RESEND_API_KEY.');
    }
    $displayName = str_replace(['\\', '"'], ['\\\\', '\\"'], $brand);
    $payload = json_encode([
        'from' => '"' . $displayName . '" <' . $sender . '>',
        'to' => [$recipient], 'reply_to' => $replyTo, 'subject' => $subject, 'text' => $body,
    ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    $request = curl_init('https://api.resend.com/emails');
    if ($request === false) throw new RuntimeException('Could not initialize the email API connection.');
    curl_setopt_array($request, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 20,
        CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $apiKey, 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => $payload,
    ]);
    $response = curl_exec($request);
    $status = (int) curl_getinfo($request, CURLINFO_HTTP_CODE);
    $curlError = curl_errno($request);
    // No redirects; never forward credentials to a different host.
    $result = is_string($response) ? json_decode($response, true) : null;
    if ($curlError !== 0 || $status < 200 || $status >= 300 || !is_array($result) || empty($result['id'])) {
        throw new RuntimeException('Resend rejected delivery (HTTP ' . $status . ', cURL ' . $curlError . ').');
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, false, 'POST required.');
}
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 65536) {
    respond(413, false, 'Your brief is too large.');
}

try {
    // Parse data only. Do not execute JS or accept the recipient from the browser.
    $source = @file_get_contents(__DIR__ . '/config/config.js');
    if ($source === false || !preg_match('/\A(?:\xEF\xBB\xBF)?\s*window\.siteConfig\s*=\s*(\{.*\})\s*;?\s*\z/s', $source, $match)) {
        throw new RuntimeException('config/config.js must assign a JSON object to window.siteConfig.');
    }
    $config = json_decode($match[1], true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($config) || !validMailbox($config['email'] ?? null)) {
        throw new RuntimeException('Set a real recipient email in config/config.js.');
    }
    $allowed = $config['form']['services'] ?? null;
    if (!is_array($allowed) || $allowed === [] || !is_string($config['name'] ?? null)
        || textLength($config['name']) < 1 || textLength($config['name']) > 100 || preg_match('/[\r\n\x00]/', $config['name'])
        || !is_string($config['form']['subject'] ?? null) || trim($config['form']['subject']) === ''
        || textLength($config['form']['subject']) < 1 || textLength($config['form']['subject']) > 100
        || preg_match('/[\r\n\x00]/', $config['form']['subject'])) {
        throw new RuntimeException('Invalid brand name, subject or service list in config/config.js.');
    }
    foreach ($allowed as $serviceOption) {
        if (!is_string($serviceOption) || trim($serviceOption) === '' || strlen($serviceOption) > 400
            || preg_match('/[\r\n\x00]/', $serviceOption)) {
            throw new RuntimeException('Invalid service in config/config.js.');
        }
    }
} catch (Throwable $error) {
    error_log('[contact] Settings: ' . $error->getMessage());
    respond(503, false, 'Contact settings unavailable. Please email us directly.');
}

$name = field('name');
$email = field('email');
$service = field('service');
$message = field('message');
if (textLength($name) < 1 || textLength($name) > 100 || preg_match('/[\r\n\x00]/', $name)
    || !validMailbox($email) || !in_array($service, $allowed, true)
    || textLength($message) < 10 || textLength($message) > 5000 || strpos($message, "\0") !== false
    || field('consent') !== 'yes' || field('website') !== '') {
    respond(422, false, 'Please check the details in your brief.');
}

try {
    $recipient = $config['email'];
    $transport = strtolower(trim($delivery['transport']));
    if ($transport === 'auto') $transport = trim($delivery['smtp_host']) !== '' ? 'smtp' : 'mail';
    $sender = trim($delivery['from_email']);
    if ($sender === '') {
        $sender = $transport === 'smtp' && trim($delivery['smtp_username']) !== ''
            ? trim($delivery['smtp_username']) : $recipient;
    }
    if (!validMailbox($sender)) throw new RuntimeException('Configure a valid CONTACT_FROM_EMAIL sender.');
    $subject = $config['form']['subject'];
    $body = "Website: {$config['name']}\nName: $name\nEmail: $email\nService: $service\n\n$message";
    $headers = [
        'From' => mailHeaderText($config['name']) . ' <' . $sender . '>',
        'Reply-To' => $email,
        'MIME-Version' => '1.0',
        'Content-Type' => 'text/plain; charset=UTF-8',
        'Content-Transfer-Encoding' => 'base64',
        'Date' => date(DATE_RFC2822),
        'Message-ID' => '<' . bin2hex(random_bytes(16)) . '@' . substr(strrchr($sender, '@'), 1) . '>',
    ];
    $encodedBody = chunk_split(base64_encode($body), 76, "\r\n");
    if ($transport === 'smtp') {
        $wire = 'To: <' . $recipient . ">\r\nSubject: " . mailHeaderText($subject) . "\r\n";
        foreach ($headers as $key => $value) $wire .= $key . ': ' . $value . "\r\n";
        sendSmtp($delivery, $sender, $recipient, $wire . "\r\n" . $encodedBody);
    } elseif ($transport === 'resend') {
        sendResend($delivery, $sender, $recipient, $email, $config['name'], $subject, $body);
    } elseif ($transport === 'mail') {
        if (!function_exists('mail') || !@mail($recipient, mailHeaderText($subject), $encodedBody, $headers)) {
            throw new RuntimeException('PHP mail() unavailable; configure SMTP or Resend.');
        }
    } else {
        throw new RuntimeException('Unknown CONTACT_MAIL_TRANSPORT.');
    }
} catch (Throwable $error) {
    error_log('[contact] Delivery: ' . $error->getMessage());
    respond(503, false, 'Email service unavailable. Please try again later or email us directly.');
}
respond(200, true);
