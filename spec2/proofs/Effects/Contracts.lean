import Effects.Body
namespace Dep
variable {n : Nat}

def allOn : Env n := fun _ => true
def anyOn : Rule n := (⟨false,allOn⟩ : Code n).run
theorem any_iff (x : Env n) : anyOn x ↔ ∃ i, x i := by simp [anyOn,run_iff,allOn]
theorem any_off (x : Env n) : anyOn x = false ↔ x = zero := by
  constructor
  · intro h; funext i; cases e : x i
    · rfl
    · have := (any_iff x).mpr ⟨i,e⟩; grind
  · rintro rfl; simp [anyOn,Code.run,zero]

inductive Shape | silent | follows | constant deriving DecidableEq
def face : Shape → Rule n
  | .silent => fun _ => false
  | .follows => anyOn
  | .constant => fun _ => true
def widen (f : Rule n) : Shape :=
  if f zero then .constant else if f allOn then .follows else .silent

theorem wider (f : Rule n) (hf : Additive f) : Below f (face (widen f)) := by
  intro x hx
  have t := monotone f hf x allOn (by simp [allOn]) hx
  unfold widen
  split
  · rfl
  · rename_i e
    apply (any_iff x).mpr
    exact (any_iff x).mp (by cases h : anyOn x
                             · rw [(any_off x).mp h] at hx; contradiction
                             · rfl)

theorem bestLegacy (f : Rule n) (hf : Additive f) (s : Shape) :
    Below (n := n) (face (widen f)) (face s) ↔ Below f (face s) := by
  constructor
  · exact fun h x hx => h x (wider _ hf x hx)
  · intro h
    cases s
    · have z := h zero; have t := h allOn
      simp [face] at z t
      simp [widen,z,t,Below,face]
    · have z := h zero
      have a := (any_off (zero : Env n)).mpr rfl
      simp [face,a] at z
      simp only [widen,z, Bool.false_eq_true,ite_false]
      split <;> simp [Below,face]
    · simp [Below,face]

-- No nonempty proper subset fits the old three modes exactly.
def first : Rule 2 := fun x => x 0
def second : Rule 2 := fun x => x 1
theorem lost (s : Shape) : face s ≠ first := by
  intro h
  have a := congrFun h (single 0)
  have b := congrFun h (single 1)
  cases s <;> revert a b <;> decide

-- A black box needs every one of the n+1 probes, in the worst case.
def Distinguishes (p : Env n → Prop) :=
  ∀ f g : Rule n, Additive f → Additive g → (∀ x, p x → f x = g x) → f = g

theorem needZero (p : Env n → Prop) (h : Distinguishes p) : p zero := by
  apply Classical.byContradiction
  intro z
  have e := h anyOn (fun _ => true) (codeAdd _) (by intro x y; rfl) (by
    intro x hx
    cases v : anyOn x
    · rw [(any_off x).mp v] at hx; contradiction
    · rfl)
  have := congrFun e zero
  exact Bool.false_ne_true (((any_off _).mpr rfl).symm.trans this)

theorem needSingle (p : Env n → Prop) (h : Distinguishes p) (i : Fin n) :
    p (single i) := by
  let s : Code n := ⟨false,fun j => i != j⟩
  have cut : ∀ x : Env n, s.run x ↔ ∃ j, i ≠ j ∧ x j := by
    intro x; simp [s,run_iff]
  apply Classical.byContradiction
  intro bad
  have e := h anyOn s.run (codeAdd _) (codeAdd _) (by
    intro x hx
    apply Bool.eq_iff_iff.mpr
    rw [any_iff,cut]
    constructor
    · rintro ⟨j,hj⟩
      apply Classical.byContradiction
      intro no
      have same : x = single i := by
        funext u
        simp [single]
        grind
      rw [same] at hx; contradiction
    · rintro ⟨j,_,hj⟩; exact ⟨j,hj⟩)
  have a := (any_iff (single i)).mpr ⟨i,by simp [single]⟩
  rw [e,cut] at a
  simp [single] at a

-- A function-valued type parameter read in both directions has two obligations.
def readFits (actual claimed : Rule n) := Below actual claimed
def writeFits (actual claimed : Rule n) := Below claimed actual
def invariantFits (actual claimed : Rule n) := readFits actual claimed ∧ writeFits actual claimed

theorem invariantExact (f g : Rule n) :
    invariantFits f g ↔ f = g := by
  constructor
  · rintro ⟨a,b⟩; funext x
    exact Bool.eq_iff_iff.mpr ⟨a x,b x⟩
  · rintro rfl; exact ⟨fun _ => id,fun _ => id⟩

theorem invariantCheck (f g : Rule n) (hf : Additive f) (hg : Additive g) :
    (fits f g && fits g f) ↔ invariantFits f g := by
  rw [Bool.and_eq_true,complete f g hf hg,complete g f hg hf]; rfl

theorem invariantPaste (f : Rule n) (hf : Additive f) :
    invariantFits f (encode f).run := (invariantExact _ _).mpr (reconstruct _ hf).symm

theorem readOnlyUnsafe :
    readFits first anyOn ∧ ¬ writeFits first anyOn ∧
    anyOn (n := 2) (single 1) = true ∧ first (single 1) = false := by
  refine ⟨fun x h => (any_iff x).mpr ⟨0,h⟩,?_,by decide,by decide⟩
  intro h
  exact Bool.false_ne_true (h (single 1) (by decide))

-- Principal forward output does not imply a least inverse assignment.
def SmallestSplit (a : Env 2) :=
  anyOn a ∧ ∀ b, anyOn b → ∀ i, a i → b i
theorem noSplit : ¬ ∃ a, SmallestSplit a := by
  rintro ⟨a,yes,minimal⟩
  obtain ⟨i,h⟩ := (any_iff a).mp yes
  have p := minimal (single 0) (by decide) i h
  have q := minimal (single 1) (by decide) i h
  simp [single] at p q
  omega

-- Exact dependence "this runner calls its argument AND the argument writes"
-- is invisible on zero and singleton inputs.
def both : Rule 2 := fun x => x 0 && x 1
theorem nonlinear :
    ¬ Additive both ∧ fits both (face .silent) = true ∧ ¬ Below both (face .silent) := by
  refine ⟨?_,by decide,?_⟩
  · intro h; have := h (single 0) (single 1); revert this; decide
  · intro h; exact Bool.false_ne_true (h allOn rfl)
end Dep
