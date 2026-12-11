enum AppBuildEnvironment {
  canary,
  beta,
  stable;

  String get desktopDisplayName => switch (this) {
    AppBuildEnvironment.stable => 'Zuno Oxygen',
    AppBuildEnvironment.beta => 'Zuno Oxygen Beta',
    AppBuildEnvironment.canary => 'Zuno Oxygen Canary',
  };
}
