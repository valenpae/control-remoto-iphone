// Motor de entrada nativo de macOS (reemplaza al script JXA, que era lento y producía tirones).
// Lee órdenes por la entrada estándar (una por línea) y las ejecuta con CoreGraphics.
//   m dx dy | d b | u b | s dx dy | k nombre mods | t base64 | media nombre | pos | stats | textmode modo | ping | quit
// El movimiento del mouse se suaviza: cada orden "m" suma a un pendiente que se va aplicando en pasos de ~2 ms.
// Compilar: clang -O2 -fobjc-arc -arch arm64 -arch x86_64 -framework Cocoa -framework ApplicationServices rcinput.m -o rcinput
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>
#include <poll.h>
#include <unistd.h>
#include <math.h>
#include <sys/time.h>

static NSDictionary<NSString *, NSNumber *> *gKeys;
static NSSet<NSString *> *gArrowKeys;
static NSSet<NSString *> *gFnKeys;

static double gTrackX, gTrackY;
static BOOL gHave = NO;
static double gPendX = 0, gPendY = 0;
static double gLastTick = 0;
static int gHeld = -1;                 // 0 izquierdo, 1 derecho, 2 medio
static double gLastDownT = 0;
static int gLastBtn = -1, gClickN = 1, gLastN = 0;
static double gLastDownX = 0, gLastDownY = 0;
static NSString *gTextMode = @"cg";
static long gEmitted = 0;
static double gScrollRemX = 0, gScrollRemY = 0;
static CGRect gBounds;
static double gBoundsAt = 0;
static const double kTau = 8.0;        // ms: constante de suavizado del movimiento

static double nowMs(void) {
  struct timeval tv;
  gettimeofday(&tv, NULL);
  return tv.tv_sec * 1000.0 + tv.tv_usec / 1000.0;
}
static void out(NSString *s) { printf("%s\n", [s UTF8String]); fflush(stdout); }
static void err(NSString *s) { fprintf(stderr, "err %s\n", [s UTF8String]); fflush(stderr); }

static CGPoint actualPos(void) {
  CGEventRef e = CGEventCreate(NULL);
  CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  return p;
}

static CGRect screenBounds(void) {
  double t = nowMs();
  if (t - gBoundsAt < 2000 && !CGRectIsNull(gBounds)) return gBounds;
  CGDirectDisplayID ids[16];
  uint32_t n = 0;
  CGGetActiveDisplayList(16, ids, &n);
  CGRect u = CGRectNull;
  for (uint32_t i = 0; i < n; i++) u = CGRectUnion(u, CGDisplayBounds(ids[i]));
  gBounds = u;
  gBoundsAt = t;
  return u;
}

static void moveBy(double dx, double dy) {
  CGPoint a = actualPos();
  // Si alguien mueve el mouse físico, seguimos desde donde esté; si no, usamos nuestra posición con decimales.
  if (!gHave || fabs(a.x - gTrackX) > 2.5 || fabs(a.y - gTrackY) > 2.5) { gTrackX = a.x; gTrackY = a.y; gHave = YES; }
  gTrackX += dx;
  gTrackY += dy;
  CGRect b = screenBounds();
  if (!CGRectIsNull(b)) {
    gTrackX = fmax(CGRectGetMinX(b), fmin(CGRectGetMaxX(b) - 1, gTrackX));
    gTrackY = fmax(CGRectGetMinY(b), fmin(CGRectGetMaxY(b) - 1, gTrackY));
  }
  CGEventType type = gHeld < 0 ? kCGEventMouseMoved
                   : gHeld == 0 ? kCGEventLeftMouseDragged
                   : gHeld == 1 ? kCGEventRightMouseDragged : kCGEventOtherMouseDragged;
  CGMouseButton btn = gHeld < 0 ? kCGMouseButtonLeft : (CGMouseButton)gHeld;
  CGEventRef ev = CGEventCreateMouseEvent(NULL, type, CGPointMake(gTrackX, gTrackY), btn);
  CGEventSetIntegerValueField(ev, kCGMouseEventDeltaX, (int64_t)lround(dx));
  CGEventSetIntegerValueField(ev, kCGMouseEventDeltaY, (int64_t)lround(dy));
  CGEventPost(kCGHIDEventTap, ev);
  CFRelease(ev);
  gEmitted++;
}

static BOOL hasPending(void) { return fabs(gPendX) > 0.001 || fabs(gPendY) > 0.001; }

static void flushPending(void) {
  if (!hasPending()) return;
  double x = gPendX, y = gPendY;
  gPendX = gPendY = 0;
  moveBy(x, y);
}

// Aplica una parte del pendiente según el tiempo transcurrido (suavizado exponencial).
static void tick(void) {
  double t = nowMs();
  double dt = t - gLastTick;
  gLastTick = t;
  if (!hasPending()) return;
  if (dt > 25) dt = 25;
  if (dt < 0.5) dt = 0.5;
  double mag = hypot(gPendX, gPendY);
  double share = mag < 0.6 ? 1.0 : 1.0 - exp(-dt / kTau);
  double sx = gPendX * share, sy = gPendY * share;
  gPendX -= sx;
  gPendY -= sy;
  moveBy(sx, sy);
}

static void button(int b, BOOL isDown) {
  flushPending();
  CGPoint p = gHave ? CGPointMake(gTrackX, gTrackY) : actualPos();
  if (isDown) {
    double now = nowMs();
    if (gLastBtn == b && now - gLastDownT < 450 && fabs(p.x - gLastDownX) < 6 && fabs(p.y - gLastDownY) < 6) gClickN = gLastN + 1;
    else gClickN = 1;
    gLastDownT = now; gLastBtn = b; gLastDownX = p.x; gLastDownY = p.y; gLastN = gClickN;
    gHeld = b;
  } else {
    gHeld = -1;
  }
  CGEventType type = isDown ? (b == 0 ? kCGEventLeftMouseDown : b == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown)
                            : (b == 0 ? kCGEventLeftMouseUp : b == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp);
  CGEventRef ev = CGEventCreateMouseEvent(NULL, type, p, (CGMouseButton)b);
  CGEventSetIntegerValueField(ev, kCGMouseEventClickState, gClickN);
  CGEventPost(kCGHIDEventTap, ev);
  CFRelease(ev);
}

static void scrollBy(double dx, double dy) {
  flushPending();
  gScrollRemX += dx; gScrollRemY += dy;
  int ix = (int)trunc(gScrollRemX), iy = (int)trunc(gScrollRemY);
  if (!ix && !iy) return;
  gScrollRemX -= ix; gScrollRemY -= iy;
  // Misma convención que el celular: positivo = el contenido baja / va a la derecha.
  CGEventRef ev = CGEventCreateScrollWheelEvent2(NULL, kCGScrollEventUnitPixel, 2, iy, ix, 0);
  CGEventPost(kCGHIDEventTap, ev);
  CFRelease(ev);
}

static void postKey(CGKeyCode code, BOOL down, CGEventFlags flags) {
  CGEventRef e = CGEventCreateKeyboardEvent(NULL, code, down);
  CGEventSetFlags(e, flags);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
}

// Pulsa una tecla como lo haría un teclado real: primero los modificadores (con su evento propio),
// y las flechas llevan la marca "fn" que exigen los atajos del sistema (Mission Control, escritorios...).
static void pressKey(NSString *name, NSArray<NSString *> *mods) {
  NSNumber *c = gKeys[name];
  if (!c) { err([NSString stringWithFormat:@"tecla desconocida %@", name]); return; }
  flushPending();
  NSDictionary *modCode = @{@"shift": @56, @"ctrl": @59, @"alt": @58, @"meta": @55};
  NSDictionary *modFlag = @{@"shift": @(kCGEventFlagMaskShift), @"ctrl": @(kCGEventFlagMaskControl),
                            @"alt": @(kCGEventFlagMaskAlternate), @"meta": @(kCGEventFlagMaskCommand)};
  CGEventFlags flags = 0;
  NSMutableArray<NSString *> *pressed = [NSMutableArray array];
  for (NSString *m in mods) {
    if (!modCode[m]) continue;
    flags |= (CGEventFlags)[modFlag[m] unsignedLongLongValue];
    postKey((CGKeyCode)[modCode[m] intValue], YES, flags);
    [pressed addObject:m];
  }
  if (pressed.count) usleep(3000);
  CGEventFlags kf = flags;
  if ([gArrowKeys containsObject:name]) kf |= kCGEventFlagMaskSecondaryFn | kCGEventFlagMaskNumericPad;
  else if ([gFnKeys containsObject:name]) kf |= kCGEventFlagMaskSecondaryFn;
  postKey((CGKeyCode)[c intValue], YES, kf);
  postKey((CGKeyCode)[c intValue], NO, kf);
  if (pressed.count) usleep(3000);
  for (NSInteger i = (NSInteger)pressed.count - 1; i >= 0; i--) {
    NSString *m = pressed[i];
    flags &= ~(CGEventFlags)[modFlag[m] unsignedLongLongValue];
    postKey((CGKeyCode)[modCode[m] intValue], NO, flags);
  }
}

static void mediaKey(NSString *name) {
  NSDictionary *map = @{@"volup": @0, @"voldown": @1, @"mute": @7, @"playpause": @16, @"next": @17, @"prev": @18};
  NSNumber *k = map[name];
  if (!k) { err([NSString stringWithFormat:@"multimedia desconocido %@", name]); return; }
  int key = k.intValue;
  for (int i = 0; i < 2; i++) {
    int st = i == 0 ? 0xA : 0xB;
    NSEvent *ev = [NSEvent otherEventWithType:NSEventTypeSystemDefined location:NSZeroPoint modifierFlags:(NSEventModifierFlags)(st << 8)
                                    timestamp:0 windowNumber:0 context:nil subtype:8 data1:(key << 16) | (st << 8) data2:-1];
    CGEventPost(kCGHIDEventTap, ev.CGEvent);
  }
}

// Escribe texto Unicode directo (no depende de la distribución del teclado).
static void typeUnicode(NSString *s) {
  NSUInteger i = 0;
  while (i < s.length) {
    NSUInteger end = i;
    while (end < s.length && end - i < 16) {
      NSRange r = [s rangeOfComposedCharacterSequenceAtIndex:end];
      end = r.location + r.length;
    }
    UniChar buf[40];
    NSUInteger n = end - i;
    if (n > 40) n = 40;
    [s getCharacters:buf range:NSMakeRange(i, n)];
    for (int d = 0; d < 2; d++) {
      CGEventRef e = CGEventCreateKeyboardEvent(NULL, 0, d == 0);
      CGEventKeyboardSetUnicodeString(e, (UniCharCount)n, buf);
      CGEventPost(kCGHIDEventTap, e);
      CFRelease(e);
    }
    i += n;
    usleep(1500);
  }
}

// Pega el texto con Cmd+V y devuelve el portapapeles anterior (si era texto).
static void typePaste(NSString *s) {
  NSPasteboard *pb = [NSPasteboard generalPasteboard];
  NSString *prev = [pb stringForType:NSPasteboardTypeString];
  [pb clearContents];
  [pb setString:s forType:NSPasteboardTypeString];
  pressKey(@"v", @[@"meta"]);
  usleep(300000);
  if (prev) { [pb clearContents]; [pb setString:prev forType:NSPasteboardTypeString]; }
}

// Letras, números y espacio con teclas reales; lo demás (tildes, símbolos, ñ, €) pegando.
static void typeSmart(NSString *s) {
  NSMutableString *run = [NSMutableString string];
  __block NSMutableString *runRef = run;
  [s enumerateSubstringsInRange:NSMakeRange(0, s.length) options:NSStringEnumerationByComposedCharacterSequences
                     usingBlock:^(NSString *ch, NSRange r, NSRange er, BOOL *stop) {
    unichar c = ch.length == 1 ? [ch characterAtIndex:0] : 0;
    BOOL simple = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == ' ';
    if (simple) {
      if (runRef.length) { typePaste(runRef); [runRef setString:@""]; }
      if (c == ' ') pressKey(@"space", @[]);
      else if (c >= 'A' && c <= 'Z') pressKey([[ch lowercaseString] copy], @[@"shift"]);
      else pressKey(ch, @[]);
    } else {
      [runRef appendString:ch];
    }
  }];
  if (run.length) typePaste(run);
}

static void typeTextB64(NSString *b64) {
  NSData *d = [[NSData alloc] initWithBase64EncodedString:b64 options:0];
  if (!d) return;
  NSString *s = [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding];
  if (!s.length) return;
  flushPending();
  if ([gTextMode isEqualToString:@"paste"]) typePaste(s);
  else if ([gTextMode isEqualToString:@"smart"]) typeSmart(s);
  else typeUnicode(s);
}

static void setupKeys(void) {
  gKeys = @{
    @"a": @0, @"s": @1, @"d": @2, @"f": @3, @"h": @4, @"g": @5, @"z": @6, @"x": @7, @"c": @8, @"v": @9, @"b": @11,
    @"q": @12, @"w": @13, @"e": @14, @"r": @15, @"y": @16, @"t": @17,
    @"1": @18, @"2": @19, @"3": @20, @"4": @21, @"6": @22, @"5": @23, @"=": @24, @"9": @25, @"7": @26, @"-": @27,
    @"8": @28, @"0": @29, @"]": @30, @"o": @31, @"u": @32, @"[": @33, @"i": @34, @"p": @35, @"l": @37, @"j": @38,
    @"'": @39, @"k": @40, @";": @41, @"\\": @42, @",": @43, @"/": @44, @"n": @45, @"m": @46, @".": @47, @"`": @50,
    @"enter": @36, @"tab": @48, @"space": @49, @"backspace": @51, @"escape": @53,
    @"left": @123, @"right": @124, @"down": @125, @"up": @126,
    @"home": @115, @"end": @119, @"pageup": @116, @"pagedown": @121, @"delete": @117,
    @"f1": @122, @"f2": @120, @"f3": @99, @"f4": @118, @"f5": @96, @"f6": @97, @"f7": @98, @"f8": @100,
    @"f9": @101, @"f10": @109, @"f11": @103, @"f12": @111,
  };
  gArrowKeys = [NSSet setWithArray:@[@"left", @"right", @"up", @"down"]];
  gFnKeys = [NSSet setWithArray:@[@"home", @"end", @"pageup", @"pagedown", @"delete"]];
}

static void handle(NSString *line) {
  NSArray<NSString *> *p = [line componentsSeparatedByString:@" "];
  NSString *cmd = p[0];
  if ([cmd isEqualToString:@"m"] && p.count >= 3) {
    if (!hasPending()) gLastTick = nowMs() - 4;
    gPendX += p[1].doubleValue;
    gPendY += p[2].doubleValue;
  } else if ([cmd isEqualToString:@"d"] || [cmd isEqualToString:@"u"]) {
    NSString *b = p.count > 1 ? p[1] : @"l";
    int bi = [b isEqualToString:@"r"] ? 1 : [b isEqualToString:@"m"] ? 2 : 0;
    button(bi, [cmd isEqualToString:@"d"]);
  } else if ([cmd isEqualToString:@"s"] && p.count >= 3) {
    scrollBy(p[1].doubleValue, p[2].doubleValue);
  } else if ([cmd isEqualToString:@"k"] && p.count >= 2) {
    NSArray *mods = (p.count > 2 && ![p[2] isEqualToString:@"-"]) ? [p[2] componentsSeparatedByString:@","] : @[];
    pressKey(p[1], mods);
  } else if ([cmd isEqualToString:@"t"] && p.count >= 2) {
    typeTextB64(p[1]);
  } else if ([cmd isEqualToString:@"media"] && p.count >= 2) {
    mediaKey(p[1]);
  } else if ([cmd isEqualToString:@"textmode"] && p.count >= 2) {
    NSString *m = p[1];
    gTextMode = ([m isEqualToString:@"paste"] || [m isEqualToString:@"smart"]) ? m : @"cg";
    out([@"textmode " stringByAppendingString:gTextMode]);
  } else if ([cmd isEqualToString:@"pos"]) {
    flushPending();
    CGPoint a = actualPos();
    out([NSString stringWithFormat:@"pos %.1f %.1f", a.x, a.y]);
  } else if ([cmd isEqualToString:@"stats"]) {
    out([NSString stringWithFormat:@"stats %ld", gEmitted]);
  } else if ([cmd isEqualToString:@"ping"]) {
    out(@"pong");
  } else if ([cmd isEqualToString:@"quit"]) {
    exit(0);
  }
}

int main(void) {
  @autoreleasepool {
    setupKeys();
    gBounds = CGRectNull;
    gLastTick = nowMs();
    out(@"ready");
  }
  static char buf[1 << 16];
  size_t len = 0;
  for (;;) {
    @autoreleasepool {
      struct pollfd pf = { .fd = 0, .events = POLLIN, .revents = 0 };
      int r = poll(&pf, 1, hasPending() ? 2 : -1);
      if (r > 0 && (pf.revents & (POLLIN | POLLHUP))) {
        ssize_t n = read(0, buf + len, sizeof(buf) - len - 1);
        if (n <= 0) break;
        len += (size_t)n;
        size_t start = 0;
        for (size_t i = 0; i < len; i++) {
          if (buf[i] != '\n') continue;
          buf[i] = 0;
          NSString *line = [[NSString alloc] initWithBytes:buf + start length:i - start encoding:NSUTF8StringEncoding];
          line = [line stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
          if (line.length) handle(line);
          start = i + 1;
        }
        if (start > 0) { memmove(buf, buf + start, len - start); len -= start; }
        if (len >= sizeof(buf) - 1) len = 0;
      } else if (r > 0) {
        break;
      }
      tick();
    }
  }
  return 0;
}
