import Foundations.Defaults.Fundamental
namespace Param

-- Interpretation of a function body with only its argument in scope.
def one (A : Type) (s : Ty) (x : Val A s) : Env A [s] :=
  push (nilEnv A) x
def invoke (e : Tm [s] t) (dev : Bool) (n : Nat) (A : Type) (x : Val A s) :=
  eval dev n (one A s x) e

theorem call {m : Mode} (R : A → B → Prop) (body : Tm [s] t)
    (dev : Bool) (l : limit m n k) (p : Rel m R s x y) :
    Sim m (Rel m R t) (invoke body dev n A x) (invoke body dev k B y) :=
  fundamental body dev l (extend (Γ := []) (ρ := nilEnv A) (σ := nilEnv B) (fun {_} i => nomatch i) p)

def never (_ : A) (_ : B) : Prop := False

-- No successful return can contain a payload. Track output before
-- success/failure as well. No case is silently reduced to a constant.
inductive SameEmpty : Run (Option A) → Run (Option B) → Prop
  | none : SameEmpty (.ret none) (.ret none)
  | fail : SameEmpty (.fail e) (.fail e)
  | more : SameEmpty .more .more
  | emit : SameEmpty x y → SameEmpty (.emit e x) (.emit e y)

theorem onlyEmpty {x : Run (Option A)} {y : Run (Option B)}
    (h : Sim .exact (Observe.OptRel never) x y) : SameEmpty x y := by
  induction h with
  | ret p => cases p with
    | none => exact .none
    | some q => contradiction
  | fail => exact .fail
  | more => exact .more
  | emit _ ih => exact .emit ih
  | extend h => contradiction

abbrev Producer := Tm [.unit] (.opt .hole)
def produce (e : Producer) (dev : Bool) (A : Type) (n : Nat) : Run (Option A) :=
  invoke e dev n A ()

theorem emptyLaw (e : Producer) (dev : Bool) (A B : Type) (n : Nat) :
    SameEmpty (produce e dev A n) (produce e dev B n) :=
  onlyEmpty (call (@never A B) e dev (.inl rfl) rfl)

theorem emptyDivergence (e : Producer) (dev : Bool) (A B : Type) :
    divergent (produce e dev A) ↔ divergent (produce e dev B) :=
  divergence (R := Observe.OptRel never) fun _ =>
    call (@never A B) e dev (.inl rfl) rfl
end Param
