import 'package:flutter_test/flutter_test.dart';
import 'package:stallseeker/core/models/stall_schedule.dart';

void main() {
  final mondayHours = <int, List<StallHoursInterval>>{
    DateTime.monday: const [StallHoursInterval(8 * 60, 17 * 60)],
  };

  test('manual close during open hours overrides until shift end', () {
    final twoPm = malaysiaInstant(2026, 11, 30, 14, 0);
    final overrideUntil = manualToggleOverrideUntil(
      instant: twoPm,
      isOpen: false,
      hours: mondayHours,
      closures: const [],
    );
    expect(overrideUntil, malaysiaInstant(2026, 11, 30, 17, 0));
  });

  test('manual open during open hours clears override so auto-close works', () {
    final threePm = malaysiaInstant(2026, 11, 30, 15, 0);
    final overrideUntil = manualToggleOverrideUntil(
      instant: threePm,
      isOpen: true,
      hours: mondayHours,
      closures: const [],
    );
    expect(overrideUntil, isNull);
  });

  test('manual open outside hours overrides until next scheduled boundary', () {
    final sevenPm = malaysiaInstant(2026, 11, 30, 19, 0);
    final multiDayHours = <int, List<StallHoursInterval>>{
      DateTime.monday: const [StallHoursInterval(8 * 60, 17 * 60)],
      DateTime.tuesday: const [StallHoursInterval(8 * 60, 17 * 60)],
    };
    final overrideUntil = manualToggleOverrideUntil(
      instant: sevenPm,
      isOpen: true,
      hours: multiDayHours,
      closures: const [],
    );
    expect(overrideUntil, malaysiaInstant(2026, 12, 1, 8, 0));
  });
}
