import Foundations.Unifier
namespace LiteralTyping
open Visible

-- Each Need denotes a predicate on already selected carriers. Decimals
-- are tested under both policies below. Negative includes written -0.
inductive Need where
  | free | whole | negative | decimal | fraction | floating | conflict
  deriving DecidableEq, Repr
open Need
inductive Carrier where
  | nat | int | dec | rat | float
  | custom (semiring eq negatable : Bool)
  deriving DecidableEq, Repr

def accepts (atRat : Bool) : Need → Carrier → Bool
  | free, _ => true
  | whole, .custom s e _ => s && e
  | negative, .custom s e n => s && e && n
  | whole, .nat | whole, .int | whole, .dec | whole, .rat => true
  | negative, .int | negative, .dec | negative, .rat => true
  | decimal, .dec | fraction, .rat | floating, .float => true
  | decimal, .rat => atRat
  | _, _ => false

def join (liftDec : Bool) : Need → Need → Need
  | free, y | y, free => y
  | conflict, _ | _, conflict => conflict
  | floating, floating => floating
  | floating, _ | _, floating => conflict
  | decimal, fraction | fraction, decimal => if liftDec then fraction else conflict
  | fraction, _ | _, fraction => fraction
  | decimal, _ | _, decimal => decimal
  | negative, _ | _, negative => negative
  | whole, whole => whole

theorem join_exact (b : Bool) (x y : Need) (t : Carrier) :
    accepts b (join b x y) t = (accepts b x t && accepts b y t) := by
  cases t with
  | custom s e n =>
    cases x <;> cases y <;> cases b <;> simp [join,accepts] <;> cases s <;> cases e <;> cases n <;> decide
  | _ => cases x <;> cases y <;> cases b <;> rfl

def collect (b : Bool) (xs : List Need) := xs.foldr (join b) free

theorem all_tests (b : Bool) (xs : List Need) (t : Carrier) :
    accepts b (collect b xs) t ↔ ∀ q ∈ xs, accepts b q t := by
  induction xs with
  | nil => simp [collect,accepts]
  | cons q qs ih =>
    change accepts b (join b q (collect b qs)) t ↔ _
    simp [join_exact,ih]

theorem same_requirements (b : Bool) (xs ys : List Need) (h : xs.Perm ys) (t : Carrier) :
    accepts b (collect b xs) t = accepts b (collect b ys) t := by
  apply Bool.eq_iff_iff.mpr
  simp only [all_tests]
  exact ⟨fun f q m => f q (h.mem_iff.mpr m), fun f q m => f q (h.mem_iff.mp m)⟩

-- The type equation problem comes from ordinary typing. A requirement is
-- attached to a type term. No requested type conversion is inserted here.
abbrev Requirements := List (Shape × Need)
def residual (σ : Sub) (rs : Requirements) : Requirements :=
  rs.map (fun (t,n) => (act σ t,n))
def satisfies (b : Bool) (interpret : Shape → Carrier) (ρ : Sub) (rs : Requirements) :=
  ∀ r ∈ rs, accepts b r.2 (interpret (act ρ r.1))

theorem factor (b : Bool) (i : Shape → Carrier) (σ ρ : Sub) (rs : Requirements) :
    satisfies b i ρ (residual σ rs) ↔ satisfies b i (act ρ ∘ σ) rs := by
  simp [satisfies,residual,comp]
  grind

def principal (b : Bool) (i : Shape → Carrier) (ps : Equations) (rs : Requirements)
    (σ : Sub) :=
  ∀ ρ, (solves ρ ps ∧ satisfies b i ρ rs) ↔
    ∃ τ, ρ = act τ ∘ σ ∧ satisfies b i τ (residual σ rs)

theorem solved (b : Bool) (i : Shape → Carrier) (ps : Equations) (rs : Requirements)
    (σ : Sub) (ok : solves σ ps) (mgu : ∀ ρ, solves ρ ps → ∀ j, act ρ (σ j) = ρ j) :
    principal b i ps rs σ := by
  intro ρ
  constructor
  · rintro ⟨h,g⟩
    have he : act ρ ∘ σ = ρ := funext (mgu ρ h)
    exact ⟨ρ,he.symm,(factor ..).mpr (he.symm ▸ g : satisfies b i (act ρ ∘ σ) rs)⟩
  · rintro ⟨τ,rfl,h⟩
    refine ⟨?_,(factor ..).mp h⟩
    clear h mgu
    induction ps with
    | nil => trivial
    | cons p ps ih =>
      simp only [solves] at ok ⊢
      exact ⟨by rw [comp,comp,ok.1],ih ok.2⟩

theorem unifier (b : Bool) (i : Shape → Carrier) (ps : Equations) (rs : Requirements) :
    match solve ps with
    | .impossible _ => ∀ ρ, ¬ solves ρ ps
    | .ok σ _ _ => principal b i ps rs σ := by
  cases solve ps with
  | impossible bad => exact bad
  | ok σ ok best => exact solved b i ps rs σ ok best

theorem decimal_choice :
    accepts true decimal .dec ∧ accepts true decimal .rat ∧
    ¬ accepts false decimal .rat ∧ join true fraction decimal = fraction ∧
    join false fraction decimal = conflict := by decide

theorem no_forced_home (b : Bool) :
    accepts b whole .nat ∧ accepts b whole .int ∧
    accepts b whole (.custom true true false) ∧
    ¬ accepts b negative .nat ∧ ¬ accepts b whole .float := by
  cases b <;> decide
end LiteralTyping
