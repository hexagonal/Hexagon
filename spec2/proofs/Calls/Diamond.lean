/-! An illustrative arithmetic hierarchy, after ordinary HM equalities have
identified a shared type variable. The model is open to arbitrarily many
user types at each capability. No solver branch consults a literal's value. -/
namespace CallStudy
namespace Diamond
set_option maxHeartbeats 1500000

-- 'decimal' means the extra ability to receive established Dec values.
-- Frac receives them via Rat, with agreement required of any other route.
-- 'signed' abbreviates the intersection, not a separate instance choice.
inductive Cap where
  | any | summable | negatable | semi | ring | num | signed | decimal | frac
  deriving DecidableEq, Repr

def Meets : Cap → Cap → Bool
  | _, .any => true
  | c, .summable => c != .any
  | c, .negatable => [.negatable,.ring,.signed,.decimal,.frac].contains c
  | c, .semi => [.semi,.ring,.num,.signed,.decimal,.frac].contains c
  | c, .ring => [.ring,.signed,.decimal,.frac].contains c
  | c, .num => [.num,.signed,.decimal,.frac].contains c
  | c, .signed => [.signed,.decimal,.frac].contains c
  | c, .decimal => [.decimal,.frac].contains c
  | c, .frac => c == .frac

def join : Cap → Cap → Cap
  | .any, c | c, .any => c
  | .frac, _ | _, .frac => .frac
  | .decimal, _ | _, .decimal => .decimal
  | .signed, _ | _, .signed => .signed
  | .summable, c | c, .summable => c
  | .negatable, .negatable => .negatable
  | .negatable, .num | .num, .negatable => .signed
  | .negatable, _ | _, .negatable => .ring
  | .semi, c | c, .semi => c
  | .ring, .ring => .ring
  | .num, .num => .num
  | _, _ => .signed

theorem diamond (c : Cap) :
    Meets c .signed = true ↔ Meets c .ring = true ∧ Meets c .num = true := by
  cases c <;> decide

-- The open-world counterexample to making Signed an ordinary independent
-- declaration. The one-way base rule does not entail the converse.
structure Declared where
  ring : Prop
  num : Prop
  signed : Prop
  bases : signed → ring ∧ num

theorem bases_insufficient :
    ∃ d : Declared, d.ring ∧ d.num ∧ ¬ d.signed :=
  ⟨⟨True,True,False,False.elim⟩,trivial,trivial,id⟩

theorem join_ok (a b c : Cap) :
    Meets c (join a b) = true ↔ Meets c a = true ∧ Meets c b = true := by
  cases a <;> cases b <;> cases c <;> decide

theorem weakest (a b : Cap) :
    (Meets (join a b) a = true ∧ Meets (join a b) b = true) ∧
    ∀ c, Meets c a = true → Meets c b = true → Meets c (join a b) = true := by
  constructor
  · apply (join_ok _ _ _).mp
    generalize join a b = x
    cases x <;> decide
  · exact fun c h k => (join_ok _ _ _).mpr ⟨h,k⟩

inductive Ty where
  | nat | int | dec | rat | fp
  | user (id : Nat) (cap : Cap)
  deriving DecidableEq, Repr

def cap : Ty → Cap
  | .nat => .num
  | .int => .signed
  | .dec => .decimal
  | .rat => .frac
  | .fp => .any
  | .user _ c => c

-- The only possible nonidentity sources for implicit exact widening.
def Wide (s t : Ty) : Prop :=
  match s with
  | .nat => Meets (cap t) .num = true
  | .int => Meets (cap t) .signed = true
  | .dec => Meets (cap t) .decimal = true
  | .rat => Meets (cap t) .frac = true
  | .fp | .user .. => s = t

theorem self (t : Ty) : Wide t t := by cases t <;> first | rfl | decide
theorem closed {s t u : Ty} (a : Wide s t) (b : Wide t u) : Wide s u := by
  have pass : ∀ d, Meets (cap t) d = true → Meets (cap u) d = true := by
    have h : Meets (cap u) (cap t) = true := by
      cases t with
      | fp | user =>
        change _ = _ at b
        rw [b]
        generalize cap u = r
        cases r <;> decide
      | _ => exact b
    generalize cap u = r at *
    generalize cap t = q at *
    intro d
    revert h
    cases d <;> cases r <;> cases q <;> decide
  cases s with
  | fp | user => change _ = _ at a; subst t; exact b
  | nat => exact pass .num a
  | int => exact pass .signed a
  | dec => exact pass .decimal a
  | rat => exact pass .frac a

theorem anti {s t : Ty} (a : Wide s t) (b : Wide t s) : s = t := by
  cases s <;> cases t <;> first | rfl | exact a | exact b.symm | contradiction | simp [Wide,cap,Meets] at a b

theorem isolated (t : Ty) : (Wide .fp t ↔ t = .fp) ∧ (Wide t .fp ↔ t = .fp) := by
  cases t <;> simp [Wide,cap,Meets]

-- A demand denotes a set of permitted instantiations.
inductive Req where
  | generic (c : Cap)
  | pin (t : Ty)
  | fail
  deriving DecidableEq, Repr

def Fits : Req → Ty → Prop
  | .generic c, t => Meets (cap t) c = true
  | .pin s, t => s = t
  | .fail, _ => False

def meet : Req → Req → Req
  | .fail, _ | _, .fail => .fail
  | .generic a, .generic b => .generic (join a b)
  | .pin t, .generic a | .generic a, .pin t =>
    if Meets (cap t) a then .pin t else .fail
  | .pin s, .pin t => if s = t then .pin t else .fail

theorem meet_ok (a b : Req) (t : Ty) :
    Fits (meet a b) t ↔ Fits a t ∧ Fits b t := by
  cases a <;> cases b <;> simp [meet,Fits,join_ok]
  all_goals split <;> grind [Fits]

def source : Ty → Req
  | .nat => .generic .num
  | .int => .generic .signed
  | .dec => .generic .decimal
  | .rat => .generic .frac
  | t => .pin t

theorem source_ok (s t : Ty) : Fits (source s) t ↔ Wide s t := by cases s <;> rfl

-- New boundaries. A Ring can be in positive characteristic. It is neither
-- sufficient to admit an Int nor sufficient to admit a Nat.
theorem int_widen (t : Ty) :
    Wide .int t ↔ Meets (cap t) .ring = true ∧ Meets (cap t) .num = true :=
  diamond _

theorem no_least_ring :
    ¬ ∃ s, Meets (cap s) .ring = true ∧ ∀ t, Meets (cap t) .ring = true → Wide s t := by
  rintro ⟨s,h,le⟩
  have a := le (.user 0 .ring) rfl
  have b := le (.user 1 .ring) rfl
  cases s <;> simp [Wide,cap,Meets] at a b h
  all_goals grind

#print axioms join_ok
#print axioms meet_ok
#print axioms no_least_ring
end Diamond
end CallStudy
