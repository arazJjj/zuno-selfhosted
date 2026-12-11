import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Zuno Phoenix: a short welcome screen shown once, on first launch only.
class PhoenixWelcomeGate extends StatefulWidget {
  const PhoenixWelcomeGate({super.key, required this.child});

  final Widget child;

  static const String _seenKey = 'zuno_phoenix_welcome_seen_v1';
  static const Color phoenixRed = Color(0xFFD0422C);

  @override
  State<PhoenixWelcomeGate> createState() => _PhoenixWelcomeGateState();
}

class _PhoenixWelcomeGateState extends State<PhoenixWelcomeGate> {
  bool _show = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final SharedPreferences prefs = await SharedPreferences.getInstance();
      final bool seen = prefs.getBool(PhoenixWelcomeGate._seenKey) ?? false;
      if (!seen && mounted) setState(() => _show = true);
    } catch (_) {}
  }

  Future<void> _dismiss() async {
    setState(() => _show = false);
    try {
      final SharedPreferences prefs = await SharedPreferences.getInstance();
      await prefs.setBool(PhoenixWelcomeGate._seenKey, true);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return widget.child;
    return Stack(
      fit: StackFit.expand,
      children: [
        widget.child,
        Material(
          color: PhoenixWelcomeGate.phoenixRed,
          child: SafeArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 32),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(28),
                    child: Image.asset(
                      'assets/images/app_icon.png',
                      width: 120,
                      height: 120,
                      errorBuilder: (_, __, ___) => const SizedBox(width: 120, height: 120),
                    ),
                  ),
                  const SizedBox(height: 28),
                  const Text(
                    'Welcome to Zuno Phoenix',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'The red edition of Zuno. Same chats, same friends, a fiery new look.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Color(0xE6FFFFFF), fontSize: 16, height: 1.4),
                  ),
                  const SizedBox(height: 36),
                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: TextButton(
                      onPressed: _dismiss,
                      style: TextButton.styleFrom(
                        backgroundColor: Colors.white,
                        foregroundColor: PhoenixWelcomeGate.phoenixRed,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      child: const Text('Get started', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
