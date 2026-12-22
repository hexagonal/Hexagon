import Foundations.Defaults.Products
namespace LocalDefaults.Examples
open Param

def observers (c : Cap) := ["Eq","Ord","Show"].contains c
def operations : Cap → List Ty
  | "Eq" => [.arr (.pair .hole .hole) .bool]
  | "Ord" => [.arr (.pair .hole .hole) .bool,.arr (.pair .hole .hole) .order]
  | "Show" => [.arr .hole .text]
  | "Named" => [.arr (.vec .hole) .text]
  | "Child" => [.arr .hole .text,.arr (.vec .hole) .text] -- inherited Named
  | "Summable" => [.arr (.pair .hole .hole) .hole,.arr .unit .hole]
  | "Columns" => [.arr .unit (.vec .text)]
  | "Inspect" => [.arr .hole .bool]
  | _ => []

-- Deliberately grant hypothetical Columns, Child and Marker instances on
-- Unit, so refusal cannot be explained by failure to find the witness.
def db : DB where
  members := operations
  structural := observers
  atom a c := match a with
    | .witness .value => observers c || ["Marker","Columns","Child"].contains c
    | .witness _ => observers c
    | .fixed "Function" => false
    | .fixed _ => true
  wrap h c := match h with
    | "Option" | "Vector" => if observers c then some [c] else none
    | "Box" => if c == "Show" then some ["Show"] else none
    | "OtherBox" => if c == "Show" then some ["Named"] else none
    | "Both" => if c == "Show" then some ["Show","Named"] else none
    | _ => none

def localOnly : Scope := ⟨[],[],fun _ => .value,[],[]⟩
def ordinary := Subject.var 0
def unitT := Subject.atom (.witness .value)
def ask (c : Cap) (t : Subject := .var 0) := finish localOnly db [(t,c)]
def container (h : String) (c : Cap) := ask c (.wrap h ordinary)

#guard container "Option" "Eq" == some [(.wrap "Option" unitT,"Eq")]
#guard container "Vector" "Eq" == some [(.wrap "Vector" unitT,"Eq")]
#guard container "Vector" "Show" == some [(.wrap "Vector" unitT,"Show")]
#guard container "Option" "Ord" == some [(.wrap "Option" unitT,"Ord")]
#guard container "Box" "Show" == some [(.wrap "Box" unitT,"Show")]
#guard container "OtherBox" "Show" == none
#guard container "Both" "Show" == none
#guard ask "Show" (.wrap "Option" (.wrap "OtherBox" ordinary)) == none
#guard ask "Eq" (.wrap "Option" (.atom (.fixed "Function"))) == none
#guard ask "Marker" ordinary == some [(unitT,"Marker")]
#guard ask "Inspect" ordinary == none  -- consumes, but no instance
#guard ask "Named" ordinary == none
#guard ask "Columns" ordinary == none
#guard ask "Child" ordinary == none
#guard ask "Summable" ordinary == none
#guard finish settingsScope db edited == some exported
#guard finish {localOnly with roots := [0]} db [(ordinary,"Eq")] == some [(ordinary,"Eq")]
#guard finish {localOnly with later := [0]} db [(ordinary,"Eq")] == none
#guard finish {localOnly with arithmetic := [0]} db [(ordinary,"Eq")] == none
#guard finish (projection [0]) db [(.var 1,"Show")] == some [(.var 1,"Show")]
#guard finish (projection [1]) db [(.var 0,"Marker")] == none
#guard finish {localOnly with kind := fun _ => .row} db [(.wrap "Option" ordinary,"Eq")] ==
  some [(.wrap "Option" (.atom (.witness .row)),"Eq")]
#guard finish {localOnly with kind := fun _ => .tail} db
  [(.wrap "Option" (.join "1" (.atom (.fixed "Char")) ordinary),"Ord")] ==
  some [(.wrap "Option" (.join "1" (.atom (.fixed "Char")) (.atom (.witness .tail))),"Ord")]
#guard finish localOnly db [(.join "1" (.wrap "Option" ordinary) (.atom (.fixed "Nat")),"Eq")] ==
  some [(.join "1" (.wrap "Option" unitT) (.atom (.fixed "Nat")),"Eq")]

#guard evaluated db [(.wrap "Box" ordinary,"Show")] 0 false (.opt .hole) == .shared
#guard evaluated db [(ordinary,"Marker")] 0 false (.opt .hole) == .shared
#guard evaluated db [(ordinary,"Marker")] 1 false (.opt .hole) == .scheme

-- A fixed helper or arbitrary consuming implementations behind a wrapper
-- may be compiled separately. This example instantiates the actual solver.
def boxGoals : List Goal := [(.wrap "Box" ordinary,"Show")]
theorem safeBox (e : Tm (.vec .hole :: context db boxGoals 0) .text)
    (f : Env A (context db boxGoals 0)) (u : Env Unit (context db boxGoals 0)) (dev : Bool) (n : Nat) :
    eval dev n (push (a:=.vec .hole) f []) e =
    eval dev n (push (a:=.vec .hole) u []) e :=
  box (p:=plan localOnly) (by decide +kernel) (by decide +kernel) e dev n f u

-- One consuming member, one non-consuming base member. Even with
-- two witnesses, the bad base can be observed.
def inherited : Tm [.arr .hole .text,.arr (.vec .hole) .text] .text :=
  .app (.var (.s .z)) .nil
def impl (A : Type) (label : String) : Env A [.arr .hole .text,.arr (.vec .hole) .text] :=
  push (a:=.arr .hole .text)
    (push (a:=.arr (.vec .hole) .text) (nilEnv A) (fun _ => .ret label)) (fun _ => .ret "same")
theorem inheritedLeak (n : Nat) :
    eval false n (impl String "strings") inherited = .ret "strings" ∧
    eval false n (impl Unit "units") inherited = .ret "units" ∧
    ask "Child" ordinary = none := ⟨rfl,rfl,by decide +kernel⟩

-- If the constrained binding below were re-created with each requested
-- dictionary, both the recorded effect count and the results could change.
def make : Tm [.arr .unit .hole] (.opt .hole) :=
  .let1 (.write (.text "start")) (.some (.app (.var (.s .z)) .unit))
def made (A : Type) (a : A) := invoke make false 1 A (fun _ => .ret a)
theorem replay :
    made Bool true = .emit (.write "start") (.ret (some true)) ∧
    made String "new" = .emit (.write "start") (.ret (some "new")) ∧
    events (seqR (made Bool true) (fun _ => made String "new")) =
      [.write "start",.write "start"] := ⟨rfl,rfl,rfl⟩

-- With two unrelated possible values, the same covariant result cannot
-- be recovered from a single dictionary-independent evaluation at Empty.
theorem noUniversalZero :
    ¬ ∃ (r : Run (Option Empty)) (f : Empty → Bool),
      Free.mapR (Option.map f) r = made Bool true := by
  rintro ⟨r,f,h⟩
  cases r with
  | emit _ r =>
    cases r with
    | ret x =>
      cases x with
      | none => cases h
      | some x => exact nomatch x
    | _ => cases h
  | _ => cases h

-- Hidden row/tail under an absent element, with a real successful source
-- and a separately compiled client, whatever the completed layout.
theorem nested {p : Plan} (vis : Nat → Bridge.PublicOps) (fixed : Atom → Bridge.PublicOps)
    (alt : Nat → Bridge.PublicOps) (form : String → Bridge.Form) (t : Subject)
    (read : Param.Helper .bool) (dev : Bool) (n : Nat) :
    let v := interpret p vis fixed alt form t
    useH read dev n (Observe.option v.f) none = useH read dev n (Observe.option v.g) none := by
  exact exactEq (consumer read dev n (Observe.optionLift (compatible p vis fixed alt form t))
    Observe.OptRel.none)
end LocalDefaults.Examples
