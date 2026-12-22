import Foundations.Defaults.Free
import Foundations.Defaults.Evidence
/- A test on constraint declarations that replaces inspecting each use. -/
namespace Consumer
open Param

-- 1. A type is `solid` when every value of it contains a value of the hidden type.
def solid : Ty → Bool
  | .hole => true
  | .pair a b => solid a || solid b
  | _ => false
-- A member consumes the hidden type when its argument cannot exist without one.
def consumes : Ty → Bool
  | .arr s _ => solid s
  | _ => false

theorem noValue (t : Ty) (h : solid t = true) (x : Val A t) (y : Val B t) :
    ¬ Rel m (@never A B) t x y := by
  induction t with
  | hole => exact id
  | pair a b l r =>
    intro ⟨p,q⟩
    rcases Bool.or_eq_true_iff.mp h with h|h
    · exact l h _ _ p
    · exact r h _ _ q
  | _ => cases h

-- Any two implementations of such a member count as equivalent,
-- including handwritten ones that fault, loop or give unrelated answers.
theorem anyInstance (t : Ty) (h : consumes t = true) (f : Val A t) (g : Val B t) :
    Rel m (@never A B) t f g := by
  cases t with
  | arr s t => intro x y p; exact absurd p (noValue s h x y)
  | _ => cases h

-- 2. Any helper, any number of such members, any two hidden types.
theorem invisible (members : List Ty) (safe : ∀ t ∈ members, consumes t = true)
    (body : Tm members .text) (dev : Bool) (n : Nat) (f : Env A members) (g : Env B members) :
    eval dev n f body = eval dev n g body := by
  have mem : ∀ {Γ t}, Ref Γ t → t ∈ Γ := by
    intro Γ t i
    induction i with
    | z => exact List.mem_cons_self ..
    | s _ ih => exact List.mem_cons_of_mem _ ih
  exact exactEq (fundamental body dev (.inl rfl) fun i => anyInstance _ (safe _ (mem i)) _ _)

-- The same for a helper that receives an empty option or vector.
theorem emptyArgument (members : List Ty) (safe : ∀ t ∈ members, consumes t = true)
    (body : Tm (.opt .hole :: .vec .hole :: members) .text) (dev : Bool) (n : Nat)
    (f : Env A members) (g : Env B members) :
    eval dev n (push (a:=.opt .hole) (push (a:=.vec .hole) f []) none) body =
    eval dev n (push (a:=.opt .hole) (push (a:=.vec .hole) g []) none) body := by
  have mem : ∀ {Γ t}, Ref Γ t → t ∈ Γ := by
    intro Γ t i
    induction i with
    | z => exact List.mem_cons_self ..
    | s _ ih => exact List.mem_cons_of_mem _ ih
  exact exactEq (fundamental body dev (.inl rfl)
    (extend (extend (fun i => anyInstance _ (safe _ (mem i)) _ _) (a:=.vec .hole) Bridge.Each.nil)
      (a:=.opt .hole) Observe.OptRel.none))

-- `Eq`, `Ord` and `Show` pass. `label`, a zero and a list of column names do not.
#guard Dict.all consumes
#guard !consumes (.arr (.vec .hole) .text)
#guard !consumes (.arr .unit .hole)
#guard !consumes (.arr .unit (.vec .text))

-- 3. Generalising a shared binding must not run it again.
def build : Tm [] (.opt .hole) := .let1 (.write (.text "built")) .none
def once : Tm [] (.pair (.opt .hole) (.opt .hole)) := .let1 build (.pair (.var .z) (.var .z))
def twice : Tm [] (.pair (.opt .hole) (.opt .hole)) := .pair build build
theorem sharing : events (eval false 1 (nilEnv Unit) once) = [.write "built"] ∧
    events (eval false 1 (nilEnv Unit) twice) = [.write "built",.write "built"] := ⟨rfl,rfl⟩
end Consumer
