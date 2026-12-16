<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');
function respond(int $status, bool $ok, string $error = ''): void {
    http_response_code($status);
    echo json_encode(['ok' => $ok, 'error' => $error]);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    respond(405, false, 'POST required.');
}
function field(string $key): string {
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}
$name = field('name');
$email = field('email');
$service = field('service');
$message = field('message');
$source = file_get_contents(__DIR__ . '/config/config.js');
if (!$source || !preg_match('/^\s*window\.siteConfig\s*=\s*(\{.*\})\s*;?\s*$/s', $source, $match)) {
    respond(503, false, 'Contact settings unavailable.');
}
$config = json_decode($match[1], true);
$allowed = $config['form']['services'] ?? [];
if ($name === '' || strlen($name) > 400 || strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $email) || !in_array($service, $allowed, true) || strlen($message) < 10 || strlen($message) > 20000 || field('consent') !== 'yes') {
    respond(422, false, 'Please check the details in your brief.');
}
$recipient = $config['email'] ?? '';
if (!filter_var($recipient, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $recipient) || preg_match('/\.example$/i', $recipient)) {
    respond(503, false, 'The studio mailbox has not been configured.');
}
$subject = str_replace(["\r", "\n"], ' ', $config['form']['subject'] ?? 'Campaign enquiry');
$body = "Name: $name\nEmail: $email\nService: $service\n\n$message";
$headers = ['From' => $recipient, 'Reply-To' => $email, 'Content-Type' => 'text/plain; charset=UTF-8'];
if (!function_exists('mail') || !@mail($recipient, $subject, $body, $headers)) {
    respond(503, false, 'Email delivery service unavailable.');
}
respond(200, true);
