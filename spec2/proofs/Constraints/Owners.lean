import Constraints.Evidence
namespace ConstraintStudy
namespace Owners
open Evidence Visible Shape Event

-- c is an outer binder, k a member binder. A hypothetical Source(c,k)
-- delegates its element to k, but its Iterable instance needs Label<c>.
def c := hole 0
def k := hole 1
def source (a b : Shape) := app (app (atom 9) a) b
def iterable := 1
def label := 2
def showCap := 3
def db : DB
  | 9, 1 => some ⟨10,fun i => if i = 0 then [label] else []⟩
  | _, _ => none
def item : Shape → Option Shape
  | app (app (atom 9) _) y => some y
  | _ => none

theorem reduces : item (source c k) = some k := rfl

theorem retained (ρ : Sub) :
    plan db (act ρ (source c k)) iterable ++ plan db (act ρ k) showCap =
    [use 9 iterable 10] ++ plan db (ρ 0) label ++ plan db (ρ 1) showCap := by
  simp [source,plan,act,head,width,demands,db,iterable,label,c,k]

-- Checking only Show<k> would overlook the missing Label at atom 7.
theorem escapes :
    plan db (source (atom 7) k) iterable = [.use 9 1 10,.missing 7 2] ∧
    plan db k showCap = [.ask k 3] := by decide
end Owners
end ConstraintStudy
