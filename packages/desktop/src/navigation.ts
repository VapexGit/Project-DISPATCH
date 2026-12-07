export function canOpenExternal(url: string): boolean {
  const protocol = URL.parse(url)?.protocol;
  return protocol === "http:" || protocol === "https:" || protocol === "mailto:";
}

export function staysOnCoordinator(url: string, coordinator: URL): boolean {
  const target = URL.parse(url);
  return target?.protocol === coordinator.protocol && target.origin === coordinator.origin;
}
