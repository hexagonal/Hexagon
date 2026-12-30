import Calls.Shared
namespace CallStudy
namespace BoundsForCalls
open Diamond

-- Every established value contributes a requirement on the ONE domain.
def collect : List Ty → Req
  | [] => .generic .any
  | x::xs => meet (source x) (collect xs)

theorem exact (xs t) : Fits (collect xs) t ↔ ∀ x ∈ xs, Wide x t := by
  induction xs with
  | nil => simp [collect,Fits,Meets]
  | cons x xs ih => rw [collect,meet_ok,source_ok,ih]; simp

theorem order (xs ys : List Ty) (p : xs.Perm ys) (t) :
    Fits (collect xs) t ↔ Fits (collect ys) t := by simp only [exact,p.mem_iff]

theorem append (xs ys t) : Fits (collect (xs ++ ys)) t ↔
    Fits (collect xs) t ∧ Fits (collect ys) t := by simp [exact]; grind

-- An established highest source is a lower bound on callbacks, and
-- determines a unique least instance only if a choice is needed.
def Top (xs : List Ty) (m : Ty) := m ∈ xs ∧ ∀ x ∈ xs, Wide x m
theorem top (xs m) (h : Top xs m) (t) :
    Fits (collect xs) t ↔ Wide m t := by
  rw [exact]
  exact ⟨fun k => k _ h.1,fun k x p => closed (h.2 x p) k⟩

theorem least (xs m) (h : Top xs m) (t : Ty) :
    (Fits (collect xs) t ∧ ∀ v, Fits (collect xs) v → Wide t v) ↔ t = m := by
  simp only [top _ _ h]
  exact ⟨fun k => anti (k.2 _ (self m)) k.1,by rintro rfl; exact ⟨self _,fun _ => id⟩⟩

theorem mixed (t : Ty) :
    Fits (collect [.nat,.int]) t ↔
      Meets (cap t) .ring = true ∧ Meets (cap t) .num = true := by
  rw [top _ .int ⟨by simp,by simp; exact ⟨rfl,rfl⟩⟩,int_widen]

-- Pinning at any single type loses an existing exact arrow.
theorem strict : ¬ ∃ fixed : Ty, ∀ d : Ty,
    Fits (collect [.nat,.int]) d ↔ d = fixed := by
  rintro ⟨fixed,h⟩
  have a := (h .int).mp (by rfl)
  have b := (h .rat).mp (by rfl)
  exact Ty.noConfusion (a.trans b.symm)

-- Faithful conversion is stronger than interpreting a numeral.
theorem literal : Fits (.generic .semi) (.user 7 .semi) ∧
    ¬ Fits (collect [.nat]) (.user 7 .semi) := by exact ⟨rfl,by simp [exact,Wide,cap,Meets]⟩

-- An identity on the callback argument does not change which source
-- types can be supplied. A fixed callback instantiation requires equality.
theorem exactArrow (xs : List Ty) (callback : Ty) :
    (∃ d, Fits (collect xs) d ∧ callback = d) ↔
    ∀ x ∈ xs, Wide x callback := by simp [exact]

-- In the scalar model a fresh request only on the result of f can set
-- that result independently. Feeding the result back into f links them.
theorem feedback (xs : List Ty) (d r : Ty) :
    (Fits (collect xs) d ∧ r = d) ↔
    ((∀ x ∈ xs, Wide x r) ∧ r = d) := by rw [exact]; grind

-- Already stored vectors have no general algebraic rule. Use only the
-- built-in views. An exact arrow demands its actual vector element type.
def stored (x d : Ty) : Prop :=
  x = d ∨ ((x = .nat ∨ x = .int) ∧
    (d = .int ∨ d = .dec ∨ d = .rat))
theorem vectors (t) : stored .nat t ∧ stored .int t ↔
    t = .int ∨ t = .dec ∨ t = .rat := by simp [stored]; grind
theorem noCommon : ¬ ∃ t, stored .dec t ∧ stored .rat t := by simp [stored]
theorem noDictionary : Wide .int (.user 8 .signed) ∧
    ¬ stored .int (.user 8 .signed) := by exact ⟨rfl,by simp [stored]⟩

-- Even with arbitrary independent predicates and optional equalities
-- there is no scheme for freely widening two UNKNOWN source variables
-- into a callback's domain. Restrict just to Nat (false) and Int (true).
def allViews (x y d : Bool) := (x = true → d = true) ∧ (y = true → d = true)
def ordinary (X Y D : Bool → Prop) (xy xd yd : Prop) (x y d : Bool) :=
  X x ∧ Y y ∧ D d ∧ (xy → x = y) ∧ (xd → x = d) ∧ (yd → y = d)
theorem impossible (X Y D : Bool → Prop) (xy xd yd : Prop) :
    ¬ ∀ x y d, allViews x y d ↔ ordinary X Y D xy xd yd x y d := by
  intro h
  have small := (h false false false).mp (by simp [allViews])
  have big := (h true true true).mp (by simp [allViews])
  have left := (h true false true).mp (by simp [allViews])
  have right := (h false true true).mp (by simp [allViews])
  have wrong := (h true false false).mpr
    ⟨big.1,small.2.1,small.2.2.1,left.2.2.2.1,
      fun k => (right.2.2.2.2.1 k).symm,fun _ => rfl⟩
  exact Bool.noConfusion (wrong.1 rfl)
-- No predicate solely of the proposed algebraic capabilities can
-- characterise this stored domain. The two types have identical capabilities.
theorem noStoredCap (P : Cap → Prop) :
    ¬ ∀ t, P (cap t) ↔ stored .nat t ∧ stored .int t := by
  intro h
  have i := (h .int).mpr (by simp [stored])
  have u := (h (.user 8 .signed)).mp i
  simp [stored] at u

theorem storedLeast (t) (h : stored .nat t ∧ stored .int t) :
    (∀ d, stored .nat d ∧ stored .int d → stored t d) ↔ t = .int := by
  rw [vectors] at h
  constructor
  · intro k
    have z := k .int (by simp [stored])
    simp [stored] at z
    grind
  · rintro rfl d hd
    exact hd.2

-- Nothing depends on the origin or spelling of a constraint. Replacing
-- a list of known sources by an equivalent demand preserves a least
-- candidate in the presence of extra conditions, if there is one.
def minimum (P : Ty → Prop) (d : Ty) := P d ∧ ∀ t, P t → Wide d t
theorem hidden (xs m) (h : Top xs m) (P : Ty → Prop) (d : Ty) :
    minimum (fun t => Fits (collect xs) t ∧ P t) d ↔
    minimum (fun t => Wide m t ∧ P t) d := by simp only [minimum,top _ _ h]

-- An uninhabited capability is not automatically a default. Even within
-- a nonempty family, two admissible nominal types can have no least.
theorem extra :
    ¬ ∃ d, minimum (fun t => Fits (collect [.nat,.int]) t ∧
      (t = .user 4 .signed ∨ t = .user 5 .signed)) d := by
  rintro ⟨d,⟨_,h⟩,k⟩
  have a := k (.user 4 .signed) ⟨rfl,Or.inl rfl⟩
  have b := k (.user 5 .signed) ⟨rfl,Or.inr rfl⟩
  rcases h with rfl|rfl <;> simp [Wide] at *
end BoundsForCalls
end CallStudy
