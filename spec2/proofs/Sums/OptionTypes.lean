import Foundations.Unifier
namespace OptionalTypes
open Visible Shape
def opt (a : Shape) := app (atom 9) a
def arrow (a b : Shape) := app (app (atom 10) a) b
-- The invocation mode has been checked separately. For read(f,x)=f?(x),
-- slot 0 is f, 1 is x, 2 is f's result, 3 is read's result.
def eqs : Equations := [(hole 0,arrow (hole 1) (hole 2)),(hole 3,opt (hole 2))]
def sigma : Sub
  | 0 => arrow (hole 1) (hole 2)
  | 3 => opt (hole 2)
  | i => hole i

theorem principal :
    solves sigma eqs ∧ ∀ s, solves s eqs → ∀ i, act s (sigma i) = s i := by
  refine ⟨⟨rfl,rfl,trivial⟩,?_⟩
  intro s h i
  simp [eqs,solves,act,arrow,opt] at h
  unfold sigma
  split <;> simp [act,arrow,opt] <;> grind

theorem commutes (s : Sub) (a : Shape) : act s (opt a) = opt (act s a) := rfl

theorem noImplicitFlatten (s : Sub) (x : Shape) :
    act s (opt (opt x)) ≠ act s (opt x) := by
  intro h
  have w := congrArg weight h
  simp [opt,weight,act] at w
  omega

-- Type operation that leaves an already visible optional at its current depth.
def automatic : Shape → Shape
  | app (atom 9) a => opt a
  | t => opt t

theorem genericGap (a : Shape) :
    act (replace 0 (opt a)) (automatic (hole 0)) ≠
      automatic (act (replace 0 (opt a)) (hole 0)) := by
  change opt (opt a) ≠ opt a
  intro h
  have w := congrArg weight h
  simp [opt,weight] at w
  omega

def fill (p a : Shape) := act (fun _ => a) p
theorem rigidOrInjective (p a b : Shape) (hne : a ≠ b)
    (h : fill p a = fill p b) : ∀ c, fill p c = fill p a := by
  induction p with
  | hole => exact (hne h).elim
  | atom => intro c; rfl
  | app f x hf hx =>
    simp only [fill,act,app.injEq] at h
    intro c
    change app (fill f c) (fill x c) = app (fill f a) (fill x a)
    rw [hf h.1 c,hx h.2 c]

-- Even over closed instances only, an ordinary output type expression
-- cannot implement this operation by uniform substitution.
theorem noPlainScheme :
    ¬ ∃ p : Shape, ∀ t, fv t = [] → fill p t = automatic t := by
  rintro ⟨p,h⟩
  have x := h (atom 1) rfl
  have y := h (opt (atom 1)) rfl
  have z := h (atom 2) rfl
  have bad := rigidOrInjective p (atom 1) (opt (atom 1)) (by simp [opt])
    (x.trans y.symm) (atom 2)
  rw [x,z] at bad
  contradiction

def infer (es : Equations) : Option Shape :=
  match solve es with
  | .ok s .. => some (s 3)
  | .impossible _ => none
def given (b : Shape) := (hole 0,arrow (atom 1) b) :: eqs
#guard infer (given (atom 2)) == some (opt (atom 2))
#guard infer (given (opt (atom 2))) == some (opt (opt (atom 2)))
#guard infer (given (opt (atom 2))).reverse == some (opt (opt (atom 2)))
#guard infer (given (opt (opt (atom 2)))) == some (opt (opt (opt (atom 2))))
#guard infer ((hole 3,opt (atom 2))::given (opt (atom 2))) == none
#guard infer ((hole 3,opt (hole 2))::given (opt (atom 2))) == some (opt (opt (atom 2)))
end OptionalTypes
