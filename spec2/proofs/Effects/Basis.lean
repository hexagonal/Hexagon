import Exceptions.Effects
namespace Dep
abbrev Env (n : Nat) := Fin n → Bool
abbrev Rule (n : Nat) := Env n → Bool
variable {n m : Nat}

def zero : Env n := fun _ => false
def single (i : Fin n) : Env n := fun j => i == j
def union (a b : Env n) : Env n := fun i => a i || b i

-- Binary joins, with constant true allowed.
def Additive (f : Rule n) := ∀ x y, f (union x y) = (f x || f y)

def restrictTo (x : Env n) (l : List (Fin n)) : Env n :=
  fun j => decide (j ∈ l) && x j

theorem restrict_cons (x : Env n) (i : Fin n) (l : List (Fin n)) :
    restrictTo x (i :: l) = union (if x i then single i else zero) (restrictTo x l) := by
  funext j
  by_cases h : j = i
  · subst j; cases e : x i <;> simp [restrictTo,union,single,zero,e]
  · cases e : x i <;> simp [restrictTo,union,single,zero,h,Ne.symm h]

structure Code (n : Nat) where
  base : Bool
  takes : Env n

def encode (f : Rule n) : Code n := ⟨f zero,fun i => !f zero && f (single i)⟩
def Code.normal (s : Code n) := ∀ i, s.base → s.takes i = false
def Code.run (s : Code n) (x : Env n) :=
  s.base || (List.finRange n).any fun i => s.takes i && x i

theorem normal (f : Rule n) : (encode f).normal := by
  intro i h
  simp [encode,show f zero = true from h]

theorem expand (f : Rule n) (h : Additive f) (x : Env n) (l : List (Fin n)) :
    f (restrictTo x l) = (f zero || l.any fun i => (encode f).takes i && x i) := by
  induction l with
  | nil =>
    have e : restrictTo x [] = zero := by funext i; simp [restrictTo,zero]
    simp [e]
  | cons i l ih =>
    rw [restrict_cons,h,ih,List.any_cons]
    cases e : x i <;> cases b : f zero <;> simp [encode,b]

theorem reconstruct (f : Rule n) (h : Additive f) : (encode f).run = f := by
  funext x
  have e : restrictTo x (List.finRange n) = x := by funext j; simp [restrictTo]
  exact (expand f h x (List.finRange n)).symm.trans (congrArg f e)

theorem run_iff (s : Code n) (x : Env n) : s.run x ↔
    s.base ∨ ∃ i, s.takes i ∧ x i := by simp [Code.run]

theorem codeAdd (s : Code n) : Additive s.run := by
  intro x y
  apply Bool.eq_iff_iff.mpr
  simp only [run_iff,union,Bool.or_eq_true]
  grind

theorem roundTrip (s : Code n) (h : s.normal) : encode s.run = s := by
  have z : s.run zero = s.base := by apply Bool.eq_iff_iff.mpr; simp [run_iff,zero]
  have d : (encode s.run).takes = s.takes := by
    funext i
    apply Bool.eq_iff_iff.mpr
    simp only [encode,z,Bool.and_eq_true, Bool.not_eq_true',run_iff,single,beq_iff_eq]
    specialize h i
    grind
  change Code.mk (s.run zero) (encode s.run).takes = _
  rw [d,z]

theorem unique (s t : Code n) (hs : s.normal) (ht : t.normal) :
    s.run = t.run ↔ s = t :=
  ⟨fun e => (roundTrip s hs).symm.trans ((congrArg encode e).trans (roundTrip t ht)), by rintro rfl; rfl⟩

def Below (f g : Rule n) := ∀ x, f x → g x
def fits (f g : Rule n) :=
  (!f zero || g zero) && (List.finRange n).all fun i => !f (single i) || g (single i)

theorem monotone (f : Rule n) (hf : Additive f) (x y : Env n) (h : ∀ i, x i → y i) :
    f x → f y := by
  have e : union x y = y := by funext i; specialize h i; apply Bool.eq_iff_iff.mpr; simp [union]; grind
  have v := hf x y
  rw [e] at v
  grind

theorem complete (f g : Rule n) (hf : Additive f) (hg : Additive g) :
    fits f g ↔ Below f g := by
  simp only [fits, Bool.and_eq_true, Bool.or_eq_true, Bool.not_eq_true', List.all_eq_true,
    List.mem_finRange, forall_const]
  constructor
  · rintro ⟨base,parts⟩ x hx
    rw [← reconstruct f hf] at hx
    rcases (run_iff _ _).mp hx with h|⟨i,a,b⟩
    · apply monotone g hg zero x (by simp [zero])
      change f zero = true at h
      grind
    · apply monotone g hg (single i) x (by simp [single]; grind)
      simp [encode] at a
      specialize parts i
      grind
  · intro le
    exact ⟨by specialize le zero; grind,fun i => by specialize le (single i); grind⟩

theorem subst (f : Rule n) (hf : Additive f) (args : Fin n → Rule m)
    (ha : ∀ i, Additive (args i)) : Additive (fun x => f (fun i => args i x)) := by
  intro x y
  have e : (fun i => args i (union x y)) = union (fun i => args i x) (fun i => args i y) :=
    funext fun i => ha i x y
  exact (congrArg f e).trans (hf _ _)

-- A formal environment can supply a narrower set of possible actual effects.
def cap (c x : Env n) : Env n := fun i => c i && x i
theorem capped (f : Rule n) (hf : Additive f) (c : Env n) :
    Additive (fun x => f (cap c x)) := by
  apply subst f hf (fun i x => c i && x i)
  intro i x y; cases c i <;> simp [union]

theorem permitted (f g : Rule n) (hf : Additive f) (hg : Additive g) (c : Env n) :
    fits (fun x => f (cap c x)) (fun x => g (cap c x)) ↔
    ∀ x, (∀ i, x i → c i) → f x → g x := by
  rw [complete _ _ (capped f hf c) (capped g hg c)]
  constructor
  · intro h x hx
    have e : cap c x = x := by funext i; specialize hx i; apply Bool.eq_iff_iff.mpr; simp [cap]; grind
    simpa [e] using h x
  · intro h x; exact h _ (by simp [cap]; grind)
end Dep
